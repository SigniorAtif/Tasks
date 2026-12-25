import { dehydrate, onlineManager, QueryClient } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
  persistQueryClientSubscribe,
} from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { occurrence } from '../calendar/model/test-builders.ts';
import { NetworkError } from './api.ts';
import { type QueuedChange, queuedChanges, queueOccurrenceChange } from './occurrence-queue.ts';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE_MS,
  createPersister,
  dehydrateOptions,
  handOverSavedCopies,
  type KeyValueStore,
  lastGoodAnswers,
  savedCopies,
  shouldPersistQuery,
  toAsyncStorage,
} from './persist.ts';
import { createQueryClient } from './query-client.ts';

/** A stand-in for IndexedDB: a Map behind the same three async functions. */
function memoryStore(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key),
    set: async (key, value) => {
      map.set(key, value);
    },
    del: async (key) => {
      map.delete(key);
    },
  };
}

const NOW = Date.parse('2026-10-13T08:32:00Z');
const DAY = 24 * 60 * 60 * 1000;

/** A real cached query, so the filter sees exactly what TanStack Query hands it. */
function cachedQuery(queryKey: unknown[], updatedAt = NOW) {
  const client = new QueryClient();
  client.setQueryData(queryKey, { any: 'data' }, { updatedAt });
  const query = client.getQueryCache().find({ queryKey });
  if (query === undefined) throw new Error('query not cached');
  return query;
}

/** `me` as it is after a refetch failed offline: status `error`, last answer kept. */
function failedRefetch(client = new QueryClient()) {
  client.setQueryData(['me'], { user: { name: 'Alice' } }, { updatedAt: NOW });
  const query = client.getQueryCache().find({ queryKey: ['me'] });
  if (query === undefined) throw new Error('query not cached');
  query.setState({ status: 'error', error: new NetworkError(), errorUpdatedAt: NOW + DAY });
  return query;
}

describe('shouldPersistQuery', () => {
  it('keeps the user, groups, series and every calendar window', () => {
    for (const key of [['me'], ['groups'], ['series'], ['calendar', '2026-10-12', '2026-10-18']]) {
      expect(shouldPersistQuery(cachedQuery(key), NOW)).toBe(true);
    }
  });

  it('never keeps healthz or keys it does not know', () => {
    expect(shouldPersistQuery(cachedQuery(['healthz']), NOW)).toBe(false);
    expect(shouldPersistQuery(cachedQuery(['something-else']), NOW)).toBe(false);
  });

  it('keeps nothing for a query that never had an answer', () => {
    const client = new QueryClient();
    const query = client.getQueryCache().build(client, { queryKey: ['me'] });
    expect(query.state.status).toBe('pending');
    expect(shouldPersistQuery(query, NOW)).toBe(false);
  });

  it('keeps the answer of a query whose latest refetch failed offline', () => {
    expect(shouldPersistQuery(failedRefetch(), NOW)).toBe(true);
  });

  it('drops answers older than the 30-day limit', () => {
    expect(shouldPersistQuery(cachedQuery(['me'], NOW - 29 * DAY), NOW)).toBe(true);
    expect(shouldPersistQuery(cachedQuery(['me'], NOW - CACHE_MAX_AGE_MS - 1), NOW)).toBe(false);
  });
});

describe('toAsyncStorage', () => {
  it('maps getItem, setItem and removeItem onto get, set and del', async () => {
    const store = memoryStore();
    const storage = toAsyncStorage(store);
    await storage.setItem('k', 'v');
    expect(store.map.get('k')).toBe('v');
    expect(await storage.getItem('k')).toBe('v');
    await storage.removeItem('k');
    expect(await storage.getItem('k')).toBeUndefined();
  });

  it('round-trips a cache through the persister: saved, then restored into a new client', async () => {
    const store = memoryStore();
    const persister = createPersister(store, 0);
    const before = new QueryClient();
    before.setQueryData(['me'], { user: { name: 'Alice' } });
    before.setQueryData(['healthz'], { sha: 'dev' });
    await persistQueryClientSave({
      queryClient: before,
      persister,
      buster: CACHE_BUSTER,
      dehydrateOptions,
    });

    const after = new QueryClient();
    await persistQueryClientRestore({ queryClient: after, persister, buster: CACHE_BUSTER });
    expect(after.getQueryData(['me'])).toEqual({ user: { name: 'Alice' } });
    expect(after.getQueryData(['healthz'])).toBeUndefined();

    // A copy saved by another version of the app is thrown away, not restored.
    const newer = new QueryClient();
    await persistQueryClientRestore({ queryClient: newer, persister, buster: 'v9.9.9' });
    expect(newer.getQueryData(['me'])).toBeUndefined();
    expect(store.map.size).toBe(0);
  });
});

describe('a restored answer', () => {
  it('is shown at once, then fetched again however recently it was saved', async () => {
    const persister = createPersister(memoryStore(), 0);
    const week = ['calendar', '2026-10-12', '2026-10-18'];
    const before = new QueryClient();
    before.setQueryData(week, { occurrences: ['saved'] }, { updatedAt: Date.now() });
    await persistQueryClientSave({
      queryClient: before,
      persister,
      buster: CACHE_BUSTER,
      dehydrateOptions,
    });

    const after = new QueryClient();
    await persistQueryClientRestore({ queryClient: after, persister, buster: CACHE_BUSTER });
    expect(after.getQueryData(week)).toEqual({ occurrences: ['saved'] });

    // The calendar counts a week as fresh for a minute. A copy saved a moment
    // ago may still be a change or two behind (the write waits up to a second),
    // so a restored week is asked for again all the same.
    const queryFn = vi.fn(async () => ({ occurrences: ['from the server'] }));
    await after.fetchQuery({ queryKey: week, queryFn, staleTime: 60_000 });
    expect(queryFn).toHaveBeenCalledOnce();
    expect(after.getQueryData(week)).toEqual({ occurrences: ['from the server'] });
  });
});

describe('lastGoodAnswers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves a query whose refetch failed as a plain success with its answer', async () => {
    // The clock stands at NOW: restoring drops answers older than 30 days, so with the
    // real clock this test would start failing a month after the date it was written.
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const persister = createPersister(memoryStore(), 0);
    const before = new QueryClient();
    failedRefetch(before);
    await persistQueryClientSave({
      queryClient: before,
      persister,
      buster: CACHE_BUSTER,
      dehydrateOptions,
    });

    // The next (offline) open finds the user, as a success, with no error attached.
    const after = new QueryClient();
    await persistQueryClientRestore({ queryClient: after, persister, buster: CACHE_BUSTER });
    expect(after.getQueryData(['me'])).toEqual({ user: { name: 'Alice' } });
    expect(after.getQueryState(['me'])).toMatchObject({
      status: 'success',
      error: null,
      dataUpdatedAt: NOW,
    });
  });

  it('leaves successful queries as they are', () => {
    const client = new QueryClient();
    client.setQueryData(['me'], { user: { name: 'Alice' } }, { updatedAt: NOW });
    const saved = {
      timestamp: NOW,
      buster: CACHE_BUSTER,
      clientState: dehydrate(client),
    };
    expect(lastGoodAnswers(saved)).toEqual(saved);
  });
});

describe('the queue of occurrence changes', () => {
  const SKIP = { status: 'cancelled', cancelReason: 'skipped' } as const;
  const CHANGE: QueuedChange = {
    seriesId: 's',
    originalDate: '2026-10-06',
    title: 'DS',
    change: SKIP,
  };

  /** Saves `client` into `store` the way the app does, both copies. */
  async function save(client: QueryClient, store: KeyValueStore) {
    for (const copy of savedCopies(store, { throttleTime: 0 })) {
      await persistQueryClientSave({ queryClient: client, ...copy });
    }
  }

  /** Restores both copies into a fresh app client, as if the app had just started. */
  async function restore(store: KeyValueStore, cacheBuster = CACHE_BUSTER) {
    const client = createQueryClient();
    for (const copy of savedCopies(store, { cacheBuster, throttleTime: 0 })) {
      await persistQueryClientRestore({ queryClient: client, ...copy });
    }
    return client;
  }

  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it.each([
    ['a class', CHANGE, '/api/v1/occurrences/s/2026-10-06'],
    ['an extra', { ...CHANGE, originalDate: null, extraId: 'e1' }, '/api/v1/extras/e1'],
  ])(
    'keeps a change to %s made offline across a reload, and sends it once resumed',
    async (_what, change, path) => {
      const store = memoryStore();
      const before = createQueryClient();
      onlineManager.setOnline(false);
      queueOccurrenceChange(before, change);
      await save(before, store);

      const after = await restore(store);
      expect(queuedChanges(after)).toEqual([{ ...change, waiting: true }]);

      const fetchMock = vi.fn(async () => Response.json(occurrence({ status: 'cancelled' })));
      vi.stubGlobal('fetch', fetchMock);
      onlineManager.setOnline(true);
      await after.resumePausedMutations();
      expect(fetchMock).toHaveBeenCalledWith(
        path,
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify(SKIP) }),
      );
      expect(queuedChanges(after)).toEqual([]);
    },
  );

  it('saves a change the moment it is queued, even just after another save', async () => {
    const store = memoryStore();
    const before = createQueryClient();
    // Saving the way the running app does: after every change to the cache.
    const stops = savedCopies(store).map((copy) =>
      persistQueryClientSubscribe({ queryClient: before, ...copy }),
    );
    onlineManager.setOnline(false);
    // A refetch lands, and both copies are saved at once...
    before.setQueryData(['me'], { user: { name: 'Alice' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    // ...then a cancel, a moment later. The app is closed 50 ms after it.
    queueOccurrenceChange(before, CHANGE);
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const stop of stops) stop();

    expect(queuedChanges(await restore(store))).toEqual([{ ...CHANGE, waiting: true }]);
  });

  it('saves a change that was mid-request as waiting, so the reload sends it again', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const store = memoryStore();
    const before = createQueryClient();
    queueOccurrenceChange(before, CHANGE);
    expect(queuedChanges(before)).toEqual([{ ...CHANGE, waiting: false }]);
    await save(before, store);

    expect(queuedChanges(await restore(store))).toEqual([{ ...CHANGE, waiting: true }]);
  });

  it('keeps queued changes when a new version drops the saved reads (spec #6, edge case 8)', async () => {
    const store = memoryStore();
    const before = createQueryClient();
    before.setQueryData(['me'], { user: { name: 'Alice' } });
    onlineManager.setOnline(false);
    queueOccurrenceChange(before, CHANGE);
    await save(before, store);

    const after = await restore(store, 'v9.9.9');
    expect(after.getQueryData(['me'])).toBeUndefined();
    expect(queuedChanges(after)).toEqual([{ ...CHANGE, waiting: true }]);
  });

  it('hands over to another tab with both copies written at once, not a second later', async () => {
    const store = memoryStore();
    const before = createQueryClient();
    before.setQueryData(['me'], { user: { name: 'Alice' } });
    onlineManager.setOnline(false);
    queueOccurrenceChange(before, CHANGE);

    await handOverSavedCopies(before, store);

    const after = await restore(store);
    expect(after.getQueryData(['me'])).toEqual({ user: { name: 'Alice' } });
    expect(queuedChanges(after)).toEqual([{ ...CHANGE, waiting: true }]);
  });

  it('saves no other write, and keeps no queue in the saved reads', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const store = memoryStore();
    const before = createQueryClient();
    before
      .getMutationCache()
      .build(before, { mutationKey: ['series'], mutationFn: () => new Promise(() => {}) })
      .execute({})
      .catch(() => {});
    queueOccurrenceChange(before, CHANGE);
    await save(before, store);

    const after = await restore(store);
    expect(after.getMutationCache().getAll()).toHaveLength(1);
    expect(queuedChanges(after)).toHaveLength(1);
  });
});
