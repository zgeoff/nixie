import { expect, test } from 'bun:test';
import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import type { CallContext } from '../accounts/make-account-caller.ts';
import type { GoogleReply, GoogleRequest } from './call-google.ts';
import { makeAskGoogle } from './make-ask-google.ts';

// An attempt whose first request Google accepts, and whose second one ends as the test says.
async function setupTest(before: GoogleRequest['method'], endSecond: () => GoogleReply) {
  const ends: (() => GoogleReply)[] = [
    () => ({ kind: 'ok', type: '', bytes: new Uint8Array(), body: null }),
  ];

  const context: CallContext = {
    read: () => Promise.reject(new Error('no request here reads the store')),
    network: { fetch: () => Promise.reject(new Error('no request here leaves')) },
    signal: new AbortController().signal,
  };

  const askGoogle = makeAskGoogle(
    () => Promise.try(ends.shift() ?? endSecond),
    context,
    'account-1',
  );

  const ask = (method: GoogleRequest['method']) =>
    askGoogle({ url: 'https://www.googleapis.com/calendar/v3/events', method: method ?? 'GET' });

  await ask(before);

  return { ask };
}

test.each([
  { before: 'GET', method: 'POST', changed: 'nothing', canClear: true },
  { before: 'POST', method: 'GET', changed: 'unknown', canClear: false },
] as const)(
  'it says of the whole attempt what the network refusing a request leaves: %j',
  async (asked) => {
    const ctx = await setupTest(asked.before, () => {
      throw new PlaceRefusedError('https://www.googleapis.com', 'it did not resolve', {
        canClear: true,
      });
    });

    const end = await toSettledResult(ctx.ask(asked.method));

    expect(end).toMatchObject({
      status: 'rejected',
      reason: { changed: asked.changed, canClear: asked.canClear },
    });
  },
);

test.each([
  { method: 'POST', changed: 'unknown' },
  { method: 'GET', changed: 'nothing' },
] as const)('it says what a request that was cut off leaves: %j', async (asked) => {
  const ctx = await setupTest('GET', () => {
    throw new SendRefusedError('The secret was removed.', { changed: 'unknown' });
  });

  const end = await toSettledResult(ctx.ask(asked.method));

  expect(end).toMatchObject({ status: 'rejected', reason: { changed: asked.changed } });
});

test.each([
  { before: 'GET', changed: 'nothing' },
  { before: 'POST', changed: 'unknown' },
] as const)('it says what a refusal by Google leaves: %j', async (asked) => {
  const ctx = await setupTest(asked.before, () => ({
    kind: 'refused',
    status: 404,
    reasons: ['notFound'],
  }));

  const reply = await ctx.ask('PATCH');

  expect(reply).toMatchObject({ kind: 'refused', changed: asked.changed });
});
