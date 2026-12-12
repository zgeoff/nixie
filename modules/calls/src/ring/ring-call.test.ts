import { expect, test } from 'bun:test';
import { readRecords, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { answerCall } from '../answer/answer-call';
import { connectCall } from '../connect/connect-call';
import { writeDoNotDisturb } from '../do-not-disturb/write-do-not-disturb';
import { hangUpCall } from '../hang-up/hang-up-call';
import { runCallSweep } from '../meter/run-call-sweep';
import { callDoNotDisturbSetCodec } from '../record/call-do-not-disturb-set-codec';
import { startCall } from '../start/start-call';
import type { TestCalls, TestCallsOptions } from '../test-utils';
import { probeStubbedCaller, startTestCalls } from '../test-utils';
import type { CallsContext } from '../types';
import { endCall } from '../utils/end-call';
import { readCall, readOpenCalls } from '../utils/read-call';
import { ringCall } from './ring-call';

async function setupTest(options: TestCallsOptions = {}) {
  const ctx = await startTestCalls(options);

  return {
    ...ctx,
    readEnds: async (): Promise<readonly (readonly unknown[])[]> => {
      const found = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.ended'] });

      return found.map((entry) => [
        entry.record.thread,
        entry.record.payload['endedBy'],
        entry.record.payload['wake'],
      ]);
    },
    hangUpOpenCalls: async (): Promise<void> => {
      for (const call of await readOpenCalls(ctx.writer.db)) {
        await hangUpCall(ctx.context, call.callID);
      }
    },
    readAnswerThreads: async (): Promise<readonly (string | null)[]> => {
      const found = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.answered'] });

      return found.map((entry) => entry.record.thread);
    },
  };
}

test('it rings with one push that lives as long as the ring, and opens a ringing call that the conversation and the ringing thread record', async () => {
  const ctx = await setupTest({ pushDevices: 2 });

  const rung = await ringCall(ctx.context, {
    thread: 'task-garden',
    reason: 'The frost warning moved up to tonight.',
  });

  const found = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['call.started', 'call.rang'],
  });

  expect({
    rung,
    sent: ctx.ringsSent,
    records: found.map((entry) => ({
      kind: entry.record.kind,
      thread: entry.record.thread,
      payload: entry.record.payload,
      erasable: entry.record.erasable,
    })),
  }).toStrictEqual({
    rung: { kind: 'ringing', callID: expect.any(String) },
    sent: [{ callID: rung.kind === 'ringing' ? rung.callID : '', timeToLiveSeconds: 45 }],
    records: [
      {
        kind: 'call.started',
        thread: conversationTaskID,
        payload: {
          callID: expect.any(String),
          taskID: ctx.createdTasks[0]?.taskID ?? '',
          startedBy: 'nixie',
          carryingSession: '',
        },
        erasable: { status: 'none' },
      },
      {
        kind: 'call.rang',
        thread: 'task-garden',
        payload: { callID: expect.any(String), deviceCount: 2 },
        erasable: {
          status: 'readable',
          fields: { reason: 'The frost warning moved up to tonight.' },
        },
      },
    ],
  });
});

test('it leaves the rung call ringing until a device answers', async () => {
  const ctx = await setupTest();
  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  const callID = rung.kind === 'ringing' ? rung.callID : '';

  const call = await readCall(ctx.writer.db, callID);

  expect(call?.state).toBe('ringing');
});

test.each([
  {
    name: 'do_not_disturb when do not disturb is on',
    options: {},
    isDoNotDisturbOn: true,
    refusal: 'do_not_disturb',
  },
  {
    name: 'quiet_hours inside the quiet hours',
    options: { isQuietHours: true },
    isDoNotDisturbOn: false,
    refusal: 'quiet_hours',
  },
  {
    name: 'no_device when no device holds a push subscription',
    options: { pushDevices: 0 },
    isDoNotDisturbOn: false,
    refusal: 'no_device',
  },
  {
    name: 'no_device when the server sends no web push',
    options: { pushDevices: 'off' },
    isDoNotDisturbOn: false,
    refusal: 'no_device',
  },
] as const)('it refuses as $name, and writes no call and sends no push', async (row) => {
  const ctx = await setupTest(row.options);

  await writeDoNotDisturb(ctx.context, row.isDoNotDisturbOn);

  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });
  const found = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.started'] });

  expect({ rung, found, sent: ctx.ringsSent }).toStrictEqual({
    rung: { kind: 'refused', refusal: row.refusal },
    found: [],
    sent: [],
  });
});

test('it refuses as call_running while a call runs', async () => {
  const ctx = await setupTest();

  await startCall(ctx.context, { carryingSession: 'identity-1' });

  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  expect([rung, ctx.ringsSent]).toStrictEqual([{ kind: 'refused', refusal: 'call_running' }, []]);
});

test('it refuses a second ring while the first still rings', async () => {
  const ctx = await setupTest();

  await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  const second = await ringCall(ctx.context, { thread: 'task-garden', reason: 'Frost.' });

  expect(second).toStrictEqual({ kind: 'refused', refusal: 'call_running' });
});

test('it rings inside the quiet hours when the voice config lets a ring through them', async () => {
  const ctx = await setupTest({ isQuietHours: true, ringInQuietHours: true });
  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  expect(rung.kind).toBe('ringing');
});

test('it stops a fourth ring within an hour with a sentence, and sends no push for it', async () => {
  const ctx = await setupTest();

  for (const reason of ['One.', 'Two.', 'Three.']) {
    const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason });

    const callID = rung.kind === 'ringing' ? rung.callID : '';

    await hangUpCall(ctx.context, callID);
  }

  const fourth = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'Four.' });

  expect([fourth, ctx.ringsSent.length]).toStrictEqual([
    {
      kind: 'failed',
      message:
        'You rang 3 times in the last hour, the most you can in an hour. Send a message instead.',
    },
    3,
  ]);
});

test('it stops a ring past the most rings in an hour that the voice config sets', async () => {
  const ctx = await setupTest();

  const context: CallsContext = {
    ...ctx.context,
    voice: {
      provider: 'gpt-live',
      credential: 'deployment:speech_key',
      ring_in_quiet_hours: false,
      ring_seconds: 45,
      rings_per_hour: 1,
    },
  };

  await ringCall(context, { thread: conversationTaskID, reason: 'One.' });

  await ctx.hangUpOpenCalls();

  const second = await ringCall(context, { thread: conversationTaskID, reason: 'Two.' });

  expect(second).toStrictEqual({
    kind: 'failed',
    message: 'You rang once in the last hour, the most you can in an hour. Send a message instead.',
  });
});

test('it rings again once an hour has passed since the third ring', async () => {
  const ctx = await setupTest();

  for (const reason of ['One.', 'Two.', 'Three.']) {
    const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason });

    const callID = rung.kind === 'ringing' ? rung.callID : '';

    await hangUpCall(ctx.context, callID);
  }

  ctx.clock.advance(60 * 60 * 1000);

  const fourth = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'Four.' });

  expect(fourth).toStrictEqual({ kind: 'ringing', callID: expect.any(String) });
});

test('it sends no push for a ring that do not disturb caught after its commit, and ends it as missed with no wake', async () => {
  const ctx = await setupTest();

  // do not disturb turns on in the ring's own transaction, after the refusals were checked
  const context: CallsContext = {
    ...ctx.context,
    createTask: async (tx, input) => {
      await writeRecordsInTransaction(tx, ctx.log, [
        {
          kind: callDoNotDisturbSetCodec.kind,
          definitions: { snapshotHash: 'sha256:aa11' },
          payload: callDoNotDisturbSetCodec.encode({ on: true }),
        },
      ]);

      return ctx.context.createTask(tx, input);
    },
  };

  const rung = await ringCall(context, { thread: 'task-garden', reason: 'Frost.' });
  const ends = await ctx.readEnds();

  expect({ rung, sent: ctx.ringsSent, ends }).toStrictEqual({
    rung: { kind: 'refused', refusal: 'do_not_disturb' },
    sent: [],
    ends: [
      [conversationTaskID, 'missed', false],
      ['task-garden', 'missed', false],
    ],
  });
});

test('it answers a ring that no push service took as no_device, and ends its call as missed with no wake', async () => {
  const ctx = await setupTest();

  ctx.setRingReach(0);

  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });
  const ends = await ctx.readEnds();

  expect([rung, ends, ctx.closedTasks.length]).toStrictEqual([
    { kind: 'refused', refusal: 'no_device' },
    [[conversationTaskID, 'missed', false]],
    1,
  ]);
});

test('it reads do not disturb that turned on while the push got ready, sends nothing, and answers do_not_disturb', async () => {
  const ctx = await setupTest();

  // the server's push reads the ring's lifetime after it reads the subscriptions
  const context: CallsContext = {
    ...ctx.context,
    ringPush: {
      countDevices: () => Promise.resolve(1),
      send: async (ring) => {
        await writeDoNotDisturb(ctx.context, true);

        const check = await ring.readSendCheck();

        return check.kind === 'hold'
          ? { kind: 'held', reason: check.reason }
          : { kind: 'sent', reached: 1 };
      },
    },
  };

  const rung = await ringCall(context, { thread: 'task-garden', reason: 'Frost.' });

  expect({ rung, ends: await ctx.readEnds() }).toStrictEqual({
    rung: { kind: 'refused', refusal: 'do_not_disturb' },
    ends: [
      [conversationTaskID, 'missed', false],
      ['task-garden', 'missed', false],
    ],
  });
});

test('it answers do_not_disturb for a ring that do not disturb held at its push, though do not disturb turned off again before the ring answers', async () => {
  const ctx = await setupTest();

  const context: CallsContext = {
    ...ctx.context,
    ringPush: {
      countDevices: () => Promise.resolve(1),
      send: async (ring) => {
        await writeDoNotDisturb(ctx.context, true);

        const check = await ring.readSendCheck();

        await writeDoNotDisturb(ctx.context, false);

        return check.kind === 'hold'
          ? { kind: 'held', reason: check.reason }
          : { kind: 'sent', reached: 1 };
      },
    },
  };

  const rung = await ringCall(context, { thread: conversationTaskID, reason: 'Frost.' });

  expect(rung).toStrictEqual({ kind: 'refused', refusal: 'do_not_disturb' });
});

test('it answers no_device for a push that reached no device, though do not disturb turned on before the ring answers', async () => {
  const ctx = await setupTest();

  const context: CallsContext = {
    ...ctx.context,
    ringPush: {
      countDevices: () => Promise.resolve(1),
      send: async () => {
        await writeDoNotDisturb(ctx.context, true);

        return { kind: 'sent', reached: 0 };
      },
    },
  };

  const rung = await ringCall(context, { thread: conversationTaskID, reason: 'Frost.' });

  expect(rung).toStrictEqual({ kind: 'refused', refusal: 'no_device' });
});

test.each([
  {
    name: 'a decline',
    end: (calls: TestCalls, callID: string) => hangUpCall(calls.context, callID),
    endedBy: 'declined',
  },
  {
    name: 'the sweep after ring_seconds',
    end: async (calls: TestCalls) => {
      calls.clock.advance(45_000);

      await runCallSweep(calls.context);
    },
    endedBy: 'missed',
  },
])(
  'it answers no_device for a push that reached no device after $name ended the ring, and keeps the one end that woke the thread',
  async (row) => {
    const ctx = await setupTest();

    const context: CallsContext = {
      ...ctx.context,
      ringPush: {
        countDevices: () => Promise.resolve(1),
        send: async (ring) => {
          await row.end(ctx, ring.callID);

          return { kind: 'sent', reached: 0 };
        },
      },
    };

    const rung = await ringCall(context, { thread: 'task-garden', reason: 'Frost.' });

    expect({ rung, ends: await ctx.readEnds() }).toStrictEqual({
      rung: { kind: 'refused', refusal: 'no_device' },
      ends: [
        [conversationTaskID, row.endedBy, false],
        ['task-garden', row.endedBy, true],
      ],
    });
  },
);

test('it answers ringing for a push that reached no device after a device answered the ring', async () => {
  const ctx = await setupTest();

  const context: CallsContext = {
    ...ctx.context,
    ringPush: {
      countDevices: () => Promise.resolve(1),
      send: async (ring) => {
        await answerCall(ctx.context, { callID: ring.callID, session: 'identity-1' });

        return { kind: 'sent', reached: 0 };
      },
    },
  };

  const rung = await ringCall(context, { thread: 'task-garden', reason: 'Frost.' });

  expect({ rung, ends: await ctx.readEnds() }).toStrictEqual({
    rung: { kind: 'ringing', callID: expect.any(String) },
    ends: [],
  });
});

test('it ends an unanswered ring as missed after ring_seconds, and wakes only the started task that rang', async () => {
  const ctx = await setupTest();

  await ringCall(ctx.context, { thread: 'task-garden', reason: 'Frost.' });

  ctx.clock.advance(45_000);

  await runCallSweep(ctx.context);

  const ends = await ctx.readEnds();

  expect(ends).toStrictEqual([
    [conversationTaskID, 'missed', false],
    ['task-garden', 'missed', true],
  ]);
});

test('it refuses an answer once ring_seconds have passed, before the sweep ends the ring', async () => {
  const ctx = await setupTest();
  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  invariant(rung.kind === 'ringing', 'the ring rang');

  ctx.clock.advance(45_000);

  const answered = await answerCall(ctx.context, { callID: rung.callID, session: 'identity-1' });

  expect(answered).toStrictEqual({ status: 'refused', error: 'WRONG_STATE' });
});

test('it leaves an answered ring connecting when a sweep that read it ringing ends it as missed', async () => {
  const ctx = await setupTest();
  const rung = await ringCall(ctx.context, { thread: conversationTaskID, reason: 'A parcel.' });

  invariant(rung.kind === 'ringing', 'the ring rang');

  await answerCall(ctx.context, { callID: rung.callID, session: 'identity-1' });

  const ended = await endCall(ctx.context, rung.callID, 'missed');
  const call = await readCall(ctx.writer.db, rung.callID);

  expect([ended, call?.state, await ctx.readEnds()]).toStrictEqual([null, 'connecting', []]);
});

test.each([
  {
    name: 'the conversation once, on the answer, and not at the hang-up',
    thread: 'conversation',
    answers: ['conversation'],
    ends: [['conversation', 'you', false]],
  },
  {
    name: 'a started task once, on the answer, and not at the hang-up',
    thread: 'task-garden',
    answers: ['task-garden'],
    ends: [
      ['conversation', 'you', false],
      ['task-garden', 'you', false],
    ],
  },
])('it wakes $name of the ring it made', async (row) => {
  const ctx = await setupTest();
  const rung = await ringCall(ctx.context, { thread: row.thread, reason: 'Frost.' });

  invariant(rung.kind === 'ringing', 'the ring rang');

  await answerCall(ctx.context, { callID: rung.callID, session: 'identity-1' });

  await connectCall(ctx.context, {
    callID: rung.callID,
    session: 'identity-1',
    sdpOffer: 'offer',
    probeCaller: probeStubbedCaller,
  });

  await hangUpCall(ctx.context, rung.callID);

  expect({
    answers: await ctx.readAnswerThreads(),
    ends: await ctx.readEnds(),
  }).toStrictEqual({ answers: row.answers, ends: row.ends });
});

test.each([
  {
    name: 'the conversation when its ring is declined',
    thread: 'conversation',
    ends: [['conversation', 'declined', true]],
  },
  {
    name: 'only the started task when its ring is declined',
    thread: 'task-garden',
    ends: [
      ['conversation', 'declined', false],
      ['task-garden', 'declined', true],
    ],
  },
])('it wakes $name', async (row) => {
  const ctx = await setupTest();
  const rung = await ringCall(ctx.context, { thread: row.thread, reason: 'Frost.' });

  invariant(rung.kind === 'ringing', 'the ring rang');

  await hangUpCall(ctx.context, rung.callID);

  expect({
    answers: await ctx.readAnswerThreads(),
    ends: await ctx.readEnds(),
  }).toStrictEqual({ answers: [], ends: row.ends });
});

test('it leaves an unanswered ring ringing 1 s before ring_seconds', async () => {
  const ctx = await setupTest();

  await ringCall(ctx.context, { thread: 'task-garden', reason: 'Frost.' });

  ctx.clock.advance(44_000);

  await runCallSweep(ctx.context);

  const ends = await ctx.readEnds();

  expect(ends).toStrictEqual([]);
});

test('it says the reason first once the answered ring connects, and keeps the line on the call thread', async () => {
  const ctx = await setupTest();

  const rung = await ringCall(ctx.context, {
    thread: conversationTaskID,
    reason: 'Frost tonight.',
  });

  const callID = rung.kind === 'ringing' ? rung.callID : '';

  await answerCall(ctx.context, { callID, session: 'identity-1' });

  await connectCall(ctx.context, {
    callID,
    session: 'identity-1',
    sdpOffer: 'offer',
    probeCaller: probeStubbedCaller,
  });

  const spoke = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.spoke'] });

  expect({
    said: ctx.speech.calls.filter((call) => call.method === 'say'),
    spoke: spoke.map((entry) => [entry.record.thread, entry.record.erasable]),
  }).toStrictEqual({
    said: [{ method: 'say', sessionID: expect.any(String), text: 'Frost tonight.' }],
    spoke: [
      [
        ctx.createdTasks[0]?.taskID ?? '',
        { status: 'readable', fields: { text: 'Frost tonight.' } },
      ],
    ],
  });
});
