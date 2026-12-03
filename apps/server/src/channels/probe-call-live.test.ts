import { expect, test } from 'bun:test';
import { connectCall, hangUpCall, startCall } from '@heynixie/calls';
import { probeStubbedCaller, startTestCalls } from '@heynixie/calls/test-utils';
import invariant from 'tiny-invariant';
import { probeCallLive } from './probe-call-live';

async function setupTest() {
  const calls = await startTestCalls();

  return {
    probe: () => probeCallLive(calls.log.writer.db),
    ring: async () => {
      const started = await startCall(calls.context, { carryingSession: 'identity-1' });

      invariant(started.status === 'started', 'the test call starts');

      return started.callID;
    },
    answer: (callID: string) =>
      connectCall(calls.context, {
        callID,
        session: 'identity-1',
        sdpOffer: 'offer',
        probeCaller: probeStubbedCaller,
      }),
    hangUp: (callID: string) => hangUpCall(calls.context, callID),
  };
}

test('#probeCallLive is false when no call exists', async () => {
  const ctx = await setupTest();
  const isLive = await ctx.probe();

  expect(isLive).toBe(false);
});

test('#probeCallLive is false while a call rings', async () => {
  const ctx = await setupTest();

  await ctx.ring();

  const isLive = await ctx.probe();

  expect(isLive).toBe(false);
});

test('#probeCallLive is true while a call is live', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.answer(callID);

  const isLive = await ctx.probe();

  expect(isLive).toBe(true);
});

test('#probeCallLive is false once the call has ended', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.answer(callID);
  await ctx.hangUp(callID);

  const isLive = await ctx.probe();

  expect(isLive).toBe(false);
});
