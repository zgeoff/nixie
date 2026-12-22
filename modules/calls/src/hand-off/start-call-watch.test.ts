import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { connectCall } from '../connect/connect-call';
import { readCallView } from '../connect/read-call-view';
import { runCallSweep } from '../meter/run-call-sweep';
import { startCall } from '../start/start-call';
import { probeStubbedCaller, startTestCalls } from '../test-utils';
import { endCall } from '../utils/end-call';
import { readCall } from '../utils/read-call';

async function setupTest() {
  const ctx = await startTestCalls();
  const started = await startCall(ctx.context, { carryingSession: 'identity-1' });

  invariant(started.status === 'started', 'the test call starts');

  const taskID = ctx.createdTasks[0]?.taskID;

  invariant(taskID !== undefined, 'the call created its task');

  await connectCall(ctx.context, {
    callID: started.callID,
    session: 'identity-1',

    probeCaller: probeStubbedCaller,
  });

  return {
    ...ctx,
    callID: started.callID,
    taskID,
    sessionID: 'fake-session-1',
    readThread: async () => {
      const entries = await readRecords(ctx.log, { afterSequence: 0, thread: taskID });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it records each slice of speech as a dictated owner message on the call thread', async () => {
  const ctx = await setupTest();

  ctx.speech.emit(ctx.sessionID, {
    kind: 'heard',
    text: 'what is on today',
    startedAtMs: 0,
    endedAtMs: 900,
  });

  const records = await waitFor(async () => {
    const thread = await ctx.readThread();

    expect(thread).toHaveLength(1);

    return thread;
  });

  expect(records[0]).toMatchObject({
    kind: 'owner_message',
    payload: { identityID: 'identity-1', isDictated: true },
    erasable: {
      status: 'readable',
      fields: {
        text: 'what is on today',
        spans: [{ start: 0, end: 16, source: 'dictated' }],
      },
    },
  });
});

test('it writes a line of small talk on the call thread as the speech layer says it, with no hand-off after it', async () => {
  const ctx = await setupTest();

  ctx.speech.emit(ctx.sessionID, { kind: 'spoke', text: 'Morning!', heardChars: 8 });

  const spoke = await waitFor(async () => {
    const thread = await ctx.readThread();

    expect(thread).toHaveLength(1);

    return thread[0];
  });

  expect({ kind: spoke?.kind, erasable: spoke?.erasable }).toStrictEqual({
    kind: 'call.spoke',
    erasable: { status: 'readable', fields: { text: 'Morning!' } },
  });
});

test('it writes the small talk that the speech layer says while a hang-up closes its session', async () => {
  const ctx = await setupTest();

  const release = ctx.speech.holdNextClose();
  const ending = endCall(ctx.context, ctx.callID, 'you');

  await waitFor(() => {
    expect(ctx.speech.calls.at(-1)).toStrictEqual({ method: 'close', sessionID: ctx.sessionID });
  });

  ctx.speech.emit(ctx.sessionID, { kind: 'spoke', text: 'Bye for now!', heardChars: 12 });

  release();

  await ending;

  const kinds = await waitFor(async () => {
    const thread = await ctx.readThread();

    expect(thread).toHaveLength(2);

    return thread.map((record) => record.kind);
  });

  expect(kinds).toStrictEqual(['call.closing', 'call.spoke']);
});

test('it asks the call thread for its last turn when the call ends', async () => {
  const ctx = await setupTest();

  await endCall(ctx.context, ctx.callID, 'you');

  const thread = await ctx.readThread();

  expect(thread.map((record) => record.kind)).toStrictEqual(['call.closing']);
});

test('it writes nothing for a speech event after the call ended', async () => {
  const ctx = await setupTest();

  await endCall(ctx.context, ctx.callID, 'you');

  ctx.speech.emit(ctx.sessionID, { kind: 'heard', text: 'hello', startedAtMs: 0, endedAtMs: 100 });

  const thread = await ctx.readThread();

  expect(thread.map((record) => record.kind)).toStrictEqual(['call.closing']);
});

test('it waits 30 s for a reconnect request when the speech session drops, then ends the call as dropped with no more charges', async () => {
  const ctx = await setupTest();

  ctx.speech.emit(ctx.sessionID, { kind: 'dropped', reason: 'the socket closed' });

  await waitFor(async () => {
    const view = await readCallView(ctx.context, ctx.callID);

    expect(view?.reconnect).toBe('dropped');
  });

  ctx.clock.advance(30_000);

  await runCallSweep(ctx.context);

  const call = await readCall(ctx.writer.db, ctx.callID);

  expect([
    call?.state,
    call?.endedBy,
    call?.minutes,
    ctx.context.sessions.has(ctx.callID),
  ]).toStrictEqual(['ended', 'dropped', 1, false]);
});

test('it logs why the speech session dropped', async () => {
  const ctx = await setupTest();

  ctx.speech.emit(ctx.sessionID, { kind: 'dropped', reason: 'the socket closed' });

  await waitFor(() => {
    expect(ctx.logged).toStrictEqual([
      {
        event: 'calls.speech_dropped',
        fields: { callID: ctx.callID, reason: 'the socket closed' },
      },
    ]);
  });
});

test('it lets the caller interrupt during the two seconds after a goodbye', async () => {
  const ctx = await setupTest();

  ctx.context.runtime.hangUps.add(ctx.callID);
  ctx.speech.emit(ctx.sessionID, { kind: 'played' });

  await waitFor(() => {
    expect(ctx.context.runtime.goodbyes.has(ctx.callID)).toBeTrue();
  });

  ctx.clock.advance(1200);
  ctx.speech.emit(ctx.sessionID, { kind: 'started' });

  await waitFor(() => {
    expect(ctx.context.runtime.goodbyes.has(ctx.callID)).toBeFalse();
  });

  ctx.clock.advance(2000);

  const call = await readCall(ctx.writer.db, ctx.callID);

  expect(call?.state).toBe('live');
});

test('it closes once after the goodbye has played and two seconds have passed', async () => {
  const ctx = await setupTest();

  ctx.context.runtime.hangUps.add(ctx.callID);
  ctx.speech.emit(ctx.sessionID, { kind: 'played' });

  await waitFor(() => {
    expect(ctx.context.runtime.goodbyes.has(ctx.callID)).toBeTrue();
  });

  ctx.clock.advance(1999);

  const call = await readCall(ctx.writer.db, ctx.callID);

  expect(call?.state).toBe('live');

  ctx.clock.advance(1);

  await waitFor(async () => {
    const ended = await readCall(ctx.writer.db, ctx.callID);

    expect(ended?.endedBy).toBe('nixie');
  });
});
