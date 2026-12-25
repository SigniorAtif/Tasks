import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { occurrence } from '../calendar/model/test-builders.ts';
import { recordOpen, reportWrong } from './events.ts';

/** The bodies sent, with each request answered in turn: a status, or no answer at all. */
function fakeServer(...replies: (number | 'no answer')[]) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_path: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      const reply = replies.shift() ?? 204;
      if (reply === 'no answer') throw new TypeError('Failed to fetch');
      return new Response(null, { status: reply });
    }),
  );
  return sent;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('recordOpen', () => {
  it('sends one open', async () => {
    const sent = fakeServer();
    await recordOpen();
    expect(sent).toEqual([{ id: expect.any(String), name: 'open' }]);
  });

  it('sends the same open again once the signal returns', async () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const sent = fakeServer('no answer');
    const recorded = recordOpen();
    await vi.advanceTimersByTimeAsync(0);
    page.dispatchEvent(new Event('online'));
    await recorded;
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('keeps trying on a weak signal or a server that is restarting, further and further apart', async () => {
    vi.stubGlobal('window', new EventTarget());
    const sent = fakeServer('no answer', 502, 'no answer');
    const recorded = recordOpen();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(8_001);
    await recorded;
    expect(new Set(sent.map((open) => open.id)).size).toBe(1);
    expect(sent).toHaveLength(4);
  });

  it.each([401, 422])('never fails, and lets go after a %i', async (status) => {
    const sent = fakeServer(status);
    await expect(recordOpen()).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });
});

it('a report names the class and its day, never its title', async () => {
  const sent = fakeServer();
  await reportWrong('r1', occurrence(), '  ');
  const { key, date } = occurrence();
  expect(sent).toEqual([{ id: 'r1', name: 'report', occurrence: key, day: date, text: null }]);
});
