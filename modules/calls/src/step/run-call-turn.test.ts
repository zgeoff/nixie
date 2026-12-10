import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { buildActionProposalInput } from '@heynixie/policy/action';
import { startTestTasks } from '@heynixie/sessions/test-utils';
import { taskStepStartedCodec, writeCallTask } from '@heynixie/tasks/runner';
import type { StepInput, StepResult } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { doNotDisturbProjection } from '../do-not-disturb/do-not-disturb-projection';
import type { TurnAnswer } from '../hand-off/send-turn-answer';
import { callsProjection } from '../projection/calls-projection';
import { ringCall } from '../ring/ring-call';
import { buildTestCallsContext } from '../test-utils';
import type { CallsContext } from '../types';
import { endCall } from '../utils/end-call';
import { readCall } from '../utils/read-call';
import { runCallStep, runCallTurn } from './run-call-turn';

async function setupTest() {
  const tasks = await startTestTasks({
    recordsAtMs: Date.parse('2027-03-09T03:00:00Z'),
    withProposals: true,
  });

  const answers: TurnAnswer[] = [];
  const closed: (readonly string[])[] = [];
  const endedTurns: string[] = [];

  const interrupt = new AbortController();

  const writeHandOff = async (handOffID: string) => {
    const [record] = await writeRecords(tasks.context.log, [
      {
        kind: 'call.handed_off',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: { callID: 'c1', handOffID, shortID: `short-${handOffID}` },
        erasable: { request: 'a request' },
      },
    ]);

    invariant(record, 'the hand-off was written');

    return record;
  };

  const writeStepStart = (input: StepInput) =>
    writeRecords(tasks.context.log, [
      {
        kind: taskStepStartedCodec.kind,
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: taskStepStartedCodec.encode({
          taskID: 'call-task',
          stepKey: input.stepKey,
          generation: input.lease.generation,
        }),
      },
    ]);

  // the runner records the step's start before it runs the step, as each claim does
  const runTurn = async (input: StepInput, runStep: () => Promise<StepResult>) => {
    await writeStepStart(input);

    return runCallTurn({
      context: tasks.context,
      hooks: {
        answer: (answer) => {
          answers.push(answer);

          return Promise.resolve();
        },
        closeCutHandOffs: (_callID, handOffIDs) => {
          closed.push(handOffIDs);
        },
        endTurn: (callID) => {
          endedTurns.push(callID);

          return Promise.resolve();
        },
      },
      input,
      callID: 'c1',
      runTurn: runStep,
    });
  };

  const buildInput = (inbox: StepInput['inbox']): StepInput => ({
    run: null,
    taskID: 'call-task',
    stepKey: 'call-task:2',
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: {
      kind: 'task',
      workID: 'call-task',
      holder: 'runner-1',
      generation: 1,
      epoch: 1,
      expiresAt: 0,
    },
    inbox,
    wake: { hop: 0, cause: { kind: 'event' } },
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: interrupt.signal,
  });

  const cut = () => {
    interrupt.abort();
  };

  const writeClosing = async () => {
    const [record] = await writeRecords(tasks.context.log, [
      {
        kind: 'call.closing',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: { callID: 'c1' },
      },
    ]);

    invariant(record, 'the closing marker was written');

    return record;
  };

  const writeProposal = () =>
    writeRecords(tasks.context.log, [
      buildActionProposalInput({
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        callSequence: 1,
        tool: 'mail.send',
        effects: ['send'],
        cause: 'no_rule',
        input: { to: 'harbour@example.test' },
        destinations: [],
      }).record,
    ]);

  // the calls module on the same log, whose call tasks are real tasks of the log
  const callsLog = {
    ...tasks.context.log,
    projections: [...tasks.context.log.projections, callsProjection, doNotDisturbProjection],
  };

  const calls = buildTestCallsContext({ log: callsLog, clock: tasks.context.clock });

  const callsContext: CallsContext = {
    ...calls.context,
    createTask: (tx, input) => writeCallTask(tx, { ...tasks.context, log: callsLog }, input),
  };

  return {
    answers,
    closed,
    endedTurns,
    callsContext,
    readCall: (callID: string) => readCall(callsLog.writer.db, callID),
    runStep: (taskID: string, runStep: () => Promise<StepResult>) =>
      runCallStep(
        {
          context: { log: callsLog },
          input: { ...buildInput([]), taskID, stepKey: `${taskID}:1` },
          runTurn: runStep,
        },
        {
          answer: () => Promise.resolve(),
          closeCutHandOffs: () => {},
          endTurn: () => Promise.resolve(),
        },
      ),
    writeHandOff,
    writeClosing,
    writeProposal,
    writeStepStart,
    runTurn,
    buildInput,
    cut,
  };
}

test('it answers each hand-off of the turn once, oldest first, when two are in its inbox', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');
  const second = await ctx.writeHandOff('h2');

  await ctx.runTurn(ctx.buildInput([first, second]), () =>
    Promise.resolve({
      next: 'wait',
      records: [],
      acknowledged: [first.sequence, second.sequence],
    }),
  );

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'answered'],
    ['h2', 'answered'],
  ]);
});

test('it answers a hand-off that landed during the turn, with the one it started on', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  await ctx.runTurn(ctx.buildInput([first]), async () => {
    const live = await ctx.writeHandOff('h2');

    return { next: 'wait', records: [], acknowledged: [first.sequence, live.sequence] };
  });

  expect(ctx.answers.map((answer) => answer.handOffID)).toStrictEqual(['h1', 'h2']);
});

test('it leaves a hand-off the turn did not take for the next turn', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');
  const second = await ctx.writeHandOff('h2');

  await ctx.runTurn(ctx.buildInput([first, second]), () =>
    Promise.resolve({ next: 'continue', records: [], acknowledged: [first.sequence] }),
  );

  expect(ctx.answers.map((answer) => answer.handOffID)).toStrictEqual(['h1']);
});

test('it answers each hand-off of a failed turn with the failure and rethrows', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');
  const second = await ctx.writeHandOff('h2');

  const ended = ctx.runTurn(ctx.buildInput([first, second]), () =>
    Promise.reject(new Error('the model failed')),
  );

  await ended.catch(() => null);

  expect(ended).rejects.toThrow('the model failed');

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'failed'],
    ['h2', 'failed'],
  ]);
});

test('it answers each hand-off of a turn that stopped at a limit with the failure', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');
  const second = await ctx.writeHandOff('h2');

  await ctx.runTurn(ctx.buildInput([first, second]), () =>
    Promise.resolve({
      next: 'continue',
      records: [],
      acknowledged: [],
      run: { activity: 'none', limit: { meter: 'turns', used: 25, limit: 25 } },
    }),
  );

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'failed'],
    ['h2', 'failed'],
  ]);
});

test('it answers a hand-off that landed during a failed turn with the failure', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  const ended = ctx.runTurn(ctx.buildInput([first]), async () => {
    await ctx.writeHandOff('h2');

    throw new Error('the model failed');
  });

  await ended.catch(() => null);

  expect(ended).rejects.toThrow('the model failed');

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'failed'],
    ['h2', 'failed'],
  ]);
});

test('it closes the hand-off a cut turn started on, and leaves one that landed during it unread for the next turn', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  ctx.cut();

  const result = await ctx.runTurn(ctx.buildInput([first]), async () => {
    const live = await ctx.writeHandOff('h2');

    return { next: 'wait', records: [], acknowledged: [first.sequence, live.sequence] };
  });

  expect(result).toStrictEqual({
    next: 'continue',
    records: [],
    acknowledged: [first.sequence],
  });

  expect({ answers: ctx.answers, closed: ctx.closed }).toStrictEqual({
    answers: [],
    closed: [['h1']],
  });
});

test('it answers the hand-off of a turn that ended on a proposal as needing approval', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  await ctx.runTurn(ctx.buildInput([first]), async () => {
    await ctx.writeProposal();

    return { next: 'wait', records: [], acknowledged: [first.sequence] };
  });

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'proposed'],
  ]);
});

test('it answers the hand-off of a rerun turn as needing approval when its first attempt made a proposal', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  const input = ctx.buildInput([first]);

  await ctx.writeStepStart(input);
  await ctx.writeProposal();

  await ctx.runTurn({ ...input, lease: { ...input.lease, generation: 2 } }, () =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [first.sequence] }),
  );

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'proposed'],
  ]);
});

test('it answers the hand-off of a turn that stopped at a limit with a proposal open as failed', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  await ctx.runTurn(ctx.buildInput([first]), async () => {
    await ctx.writeProposal();

    return {
      next: 'continue',
      records: [],
      acknowledged: [],
      run: { activity: 'none', limit: { meter: 'turns', used: 25, limit: 25 } },
    };
  });

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'failed'],
  ]);
});

test('it answers the hand-off of a turn after a proposal an earlier turn made with its reply', async () => {
  const ctx = await setupTest();

  await ctx.writeProposal();

  const first = await ctx.writeHandOff('h1');

  await ctx.runTurn(ctx.buildInput([first]), () =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [first.sequence] }),
  );

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h1', 'answered'],
  ]);
});

test('it answers a hand-off a cut turn released with its reply when the cut turn made a proposal', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  const landed: LogRecord[] = [];

  await ctx.runTurn(ctx.buildInput([first]), async () => {
    const live = await ctx.writeHandOff('h2');

    landed.push(live);

    await ctx.writeProposal();

    ctx.cut();

    return { next: 'wait', records: [], acknowledged: [first.sequence, live.sequence] };
  });

  const [live] = landed;

  invariant(live, 'the cut turn wrote the live hand-off');

  await ctx.runTurn(
    {
      ...ctx.buildInput([live]),
      stepKey: 'call-task:3',
      interrupt: new AbortController().signal,
    },
    () => Promise.resolve({ next: 'wait', records: [], acknowledged: [live.sequence] }),
  );

  expect(ctx.answers.map((answer) => [answer.handOffID, answer.outcome])).toStrictEqual([
    ['h2', 'answered'],
  ]);
});

test('it ends the turn of the call after it sends the answers', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeHandOff('h1');

  await ctx.runTurn(ctx.buildInput([first]), () =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [first.sequence] }),
  );

  expect({ answered: ctx.answers.length, ended: ctx.endedTurns }).toStrictEqual({
    answered: 1,
    ended: ['c1'],
  });
});

test('it reports the closing turn to the conversation with a wake, so the promised summary reaches it', async () => {
  const ctx = await setupTest();
  const closing = await ctx.writeClosing();

  const result = await ctx.runTurn(ctx.buildInput([closing]), () =>
    Promise.reject(new Error('the model failed')),
  );

  expect(result.messages).toStrictEqual([
    {
      to: 'conversation',
      kind: 'report',
      body: 'The call c1 ended with no summary. Its record is the thread of the task call-task.',
      replyTo: null,
      onBehalfOf: [],
      wake: true,
    },
  ]);
});

test.each([
  { name: 'missed', endedBy: 'missed' },
  { name: 'declined', endedBy: 'you' },
] as const)(
  '#runCallStep runs no turn for a ring that ended as $name before the step read it',
  async (row) => {
    const ctx = await setupTest();

    const rung = await ringCall(ctx.callsContext, {
      thread: conversationTaskID,
      reason: 'A parcel.',
    });

    invariant(rung.kind === 'ringing', 'the ring rang');

    await endCall(ctx.callsContext, rung.callID, row.endedBy);

    const call = await ctx.readCall(rung.callID);

    invariant(call !== null, 'the ring wrote a call');

    const turns: string[] = [];

    const result = await ctx.runStep(call.taskID, () => {
      turns.push(call.taskID);

      return Promise.reject(new Error('a ring that nobody answered ran a turn'));
    });

    expect({ turns, next: result.next, run: result.run }).toStrictEqual({
      turns: [],
      next: 'wait',
      run: { activity: 'none' },
    });
  },
);
