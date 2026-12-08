import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import { connectCall } from '../connect/connect-call';
import { hangUpCall } from '../hang-up/hang-up-call';
import { runCallSweep } from '../meter/run-call-sweep';
import { probeStubbedCaller, seedRingingCall, startTestCalls } from '../test-utils';
import { readCall } from '../utils/read-call';
import { answerCall } from './answer-call';

async function setupTest() {
  const ctx = await startTestCalls();
  const ringing = await seedRingingCall(ctx.context);

  return { ...ctx, callID: ringing.callID };
}

test('it moves a ringing call to connecting, carried by the session that answered', async () => {
  const ctx = await setupTest();
  const result = await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });
  const call = await readCall(ctx.writer.db, ctx.callID);

  expect([result, call?.state, call?.carryingSession]).toStrictEqual([
    { status: 'answered', callID: ctx.callID },
    'connecting',
    'identity-1',
  ]);
});

test('it writes the answered record on the conversation thread', async () => {
  const ctx = await setupTest();

  await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });

  const found = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.answered'] });

  expect(found.map((entry) => [entry.record.thread, entry.record.payload])).toStrictEqual([
    [conversationTaskID, { callID: ctx.callID, carryingSession: 'identity-1' }],
  ]);
});

test('it lets the session that answered connect the call', async () => {
  const ctx = await setupTest();

  await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });

  const connected = await connectCall(ctx.context, {
    callID: ctx.callID,
    session: 'identity-1',
    sdpOffer: 'offer',
    probeCaller: probeStubbedCaller,
  });

  const call = await readCall(ctx.writer.db, ctx.callID);

  expect([connected.status, call?.state]).toStrictEqual(['connected', 'live']);
});

test('it refuses a second device that answers after the first, and keeps the first as the carrier', async () => {
  const ctx = await setupTest();

  await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });

  const second = await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-2' });
  const call = await readCall(ctx.writer.db, ctx.callID);

  expect([second, call?.carryingSession]).toStrictEqual([
    { status: 'refused', error: 'WRONG_STATE' },
    'identity-1',
  ]);
});

test('it answers the carrying device that asks again the same way, and writes no second record', async () => {
  const ctx = await setupTest();

  await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });

  const again = await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });
  const found = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.answered'] });

  expect([again, found]).toStrictEqual([
    { status: 'answered', callID: ctx.callID },
    [expect.anything()],
  ]);
});

test('it lets one of 2 devices that answer at once carry the call', async () => {
  const ctx = await setupTest();

  const results = await Promise.all([
    answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' }),
    answerCall(ctx.context, { callID: ctx.callID, session: 'identity-2' }),
  ]);

  expect(results.map((result) => result.status).toSorted()).toStrictEqual(['answered', 'refused']);
});

test('it refuses a ring that has ended', async () => {
  const ctx = await setupTest();

  await hangUpCall(ctx.context, ctx.callID);

  const result = await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });

  expect(result).toStrictEqual({ status: 'refused', error: 'WRONG_STATE' });
});

test('it refuses a call ID that no call has', async () => {
  const ctx = await setupTest();
  const result = await answerCall(ctx.context, { callID: 'no-such-call', session: 'identity-1' });

  expect(result).toStrictEqual({ status: 'refused', error: 'CALL_NOT_FOUND' });
});

test('it gives a ring answered late the whole connecting limit from its answer', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(40_000);

  await answerCall(ctx.context, { callID: ctx.callID, session: 'identity-1' });
  await runCallSweep(ctx.context);

  const call = await readCall(ctx.writer.db, ctx.callID);

  expect(call?.state).toBe('connecting');
});
