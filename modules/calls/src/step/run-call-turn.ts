import type { CallStep } from '@heynixie/sessions/runner';
import { buildStepRunID, readCallTask } from '@heynixie/tasks/runner';
import type { StepInput, StepResult, TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { Call } from '../types';
import { readCall } from '../utils/read-call';
import { renderNoSummaryReport } from '../utils/render-no-summary-report';
import { readCallOutcomes } from './read-call-outcomes';
import { readTurnReplies } from './read-turn-replies';
import { writeCallReportCopies } from './write-call-report-copies';

export async function runCallStep(step: CallStep): Promise<StepResult> {
  const call = await readCallTask(step.context, step.input.taskID);

  invariant(call !== null, `the task ${step.input.taskID} is no call's`);

  const state = await readCall(step.context.log.writer.db, call.callID);

  if (state !== null && isUnansweredRing(state)) {
    return {
      next: 'wait',
      records: [],
      acknowledged: [],
      run: { activity: 'none' },
      sessionBoundary: step.input.sessionBoundary,
    };
  }

  return runCallTurn({
    context: step.context,
    input: step.input,
    callID: call.callID,
    runTurn: step.runTurn,
  });
}

export interface CallTurn {
  readonly context: Pick<TasksContext, 'log'>;
  readonly input: StepInput;
  readonly callID: string;

  // runs the model turn of the call's step
  readonly runTurn: () => Promise<StepResult>;
}

export async function runCallTurn(turn: CallTurn): Promise<StepResult> {
  const native = turn.input.inbox.some(
    (record) => record.kind === 'call.closing' && record.payload['native'] === true,
  );

  const result = native ? await turn.runTurn().catch(() => null) : null;

  const replies =
    result === null
      ? null
      : await readTurnReplies(turn.context, turn.input.taskID, buildStepRunID(turn.input));

  const summary = replies?.texts.join('\n\n').trim() ?? '';

  const fallback =
    native && summary === '' ? await readCallOutcomes(turn.context.log, turn.input.taskID) : [];

  const body =
    summary === ''
      ? [renderNoSummaryReport(turn.callID, turn.input.taskID), ...fallback].join('\n')
      : `${summary}\n\nCall transcript: log.read({ thread: "${turn.input.taskID}" }).`;

  return {
    ...(result ?? { records: [], acknowledged: turn.input.inbox.map((record) => record.sequence) }),
    next: 'done',
    isFinal: true,
    sessionBoundary: result?.sessionBoundary ?? turn.input.sessionBoundary,
    messages: [
      {
        to: conversationTaskID,
        kind: 'report',
        writeBeside: (tx, messageID) =>
          writeCallReportCopies(tx, turn.context.log, turn.input.taskID, messageID),
        body,
        replyTo: null,

        // the ended notice told the conversation a summary follows, so the summary wakes it
        wake: true,
      },
    ],
  };
}

// A call the user started is answered as it starts, so only a ring can lack an answer.
function isUnansweredRing(call: Pick<Call, 'startedBy' | 'answeredAtMs'>): boolean {
  return call.startedBy === 'nixie' && call.answeredAtMs === null;
}
