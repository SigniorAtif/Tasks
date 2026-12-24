import { afterEach, describe, expect, it, vi } from 'vitest';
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recordOpen', () => {
  it('sends one open', async () => {
    const sent = fakeServer();
    await recordOpen();
    expect(sent).toEqual([{ id: expect.any(String), name: 'open' }]);
  });

  it('with no signal, sends the same open once the signal returns', async () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const sent = fakeServer('no answer');
    await recordOpen();
    page.dispatchEvent(new Event('online'));
    page.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual(sent[0]);
  });

  it('never fails, and lets go of what the server refuses', async () => {
    const sent = fakeServer(401);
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
