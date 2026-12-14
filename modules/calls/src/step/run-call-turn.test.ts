import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { startTestTasks } from '@heynixie/sessions/test-utils';
import { taskStepStartedCodec, writeCallTask } from '@heynixie/tasks/runner';
import type { StepInput, StepResult } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { doNotDisturbProjection } from '../do-not-disturb/do-not-disturb-projection';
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
      input,
      callID: 'c1',
      runTurn: runStep,
    });
  };

  const signal = new AbortController().signal;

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
    signal,
    interrupt: new AbortController().signal,
  });

  const writeClosing = async (native = true) => {
    const [record] = await writeRecords(tasks.context.log, [
      {
        kind: 'call.closing',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: { callID: 'c1', ...(native ? { native: true } : {}) },
      },
    ]);

    invariant(record, 'the closing marker was written');

    return record;
  };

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
    callsContext,
    readCall: (callID: string) => readCall(callsLog.writer.db, callID),
    runStep: (taskID: string, runStep: () => Promise<StepResult>) =>
      runCallStep({
        context: { log: callsLog },
        input: { ...buildInput([]), taskID, stepKey: `${taskID}:1` },
        runTurn: runStep,
      }),
    writeClosing,
    writeStepStart,
    runTurn,
    buildInput,
  };
}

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
      wake: true,
      writeBeside: expect.any(Function),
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

test('it closes a legacy call without sending its transcript to the conversation model', async () => {
  const ctx = await setupTest();
  const closing = await ctx.writeClosing(false);

  const turns: string[] = [];

  const result = await ctx.runTurn(ctx.buildInput([closing]), () => {
    turns.push('started');

    return Promise.resolve({ next: 'done', records: [], acknowledged: [] });
  });

  expect(turns).toStrictEqual([]);
  expect(result.messages?.[0]?.body).toContain('no summary');
});
