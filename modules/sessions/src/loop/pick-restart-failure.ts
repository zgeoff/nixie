import type { LogRecord } from '@heynixie/log/records';
import { modelMessageCodec, modelRequestEndedCodec } from '@heynixie/models';
import { taskStepErroredCodec, taskStepInterruptedCodec } from '@heynixie/tasks/task';

export interface RestartFacts {
  readonly isConversation: boolean;

  // how many unanswered requests in a row stop the conversation's turn
  readonly unansweredLimit: number;
}

export interface RestartFailure {
  readonly reason: 'interrupted' | 'requests_unanswered';
}

// Takes the thread's records of the turn and the step, in sequence order. The first interruption
// of a step costs nothing, and each later one fails the step until a step error answers it. The
// conversation, which no step error fails, holds after its limit of unanswered requests in a row.
export function pickRestartFailure(
  records: readonly LogRecord[],
  stepKey: string,
  facts: RestartFacts,
): RestartFailure | null {
  if (facts.isConversation && isUnansweredToLimit(records, facts.unansweredLimit)) {
    return { reason: 'requests_unanswered' };
  }

  if (isInterruptedAgain(records, stepKey)) {
    return { reason: 'interrupted' };
  }

  return null;
}

// The count starts after the turn's last end and after the last step error that this rule threw.
// A request with no end yet counts as unanswered, because the step stores it as interrupted.
function isUnansweredToLimit(records: readonly LogRecord[], limit: number): boolean {
  const start = records.findLast(
    (record) =>
      record.kind === 'model.turn_ended' ||
      (record.kind === 'task.step_errored' &&
        taskStepErroredCodec.decode(record.payload).reason === 'requests_unanswered'),
  );

  const after = start === undefined ? -1 : start.sequence;

  const requests = records.filter(
    (record) => record.kind === 'model.request_started' && record.sequence > after,
  );

  const last = requests.slice(-limit);

  return last.length === limit && last.every((request) => isUnanswered(records, request.sequence));
}

function isUnanswered(records: readonly LogRecord[], request: number): boolean {
  const isAnswered = records.some(
    (record) =>
      record.kind === 'model.message' &&
      modelMessageCodec.decode(record.payload).request === request,
  );

  const end = records.find(
    (record) =>
      record.kind === 'model.request_ended' &&
      modelRequestEndedCodec.decode(record.payload).request === request,
  );

  if (isAnswered) {
    return false;
  }

  if (end === undefined) {
    return true;
  }

  const payload = modelRequestEndedCodec.decode(end.payload);

  return payload.outcome === 'interrupted' || payload.error === 'guest';
}

// A step that ended held, as one a forget cut does, was not killed, so it counts nothing.
function isInterruptedAgain(records: readonly LogRecord[], stepKey: string): boolean {
  const interruptions = records.filter((record) => {
    if (record.kind !== 'task.step_interrupted') {
      return false;
    }

    const payload = taskStepInterruptedCodec.decode(record.payload);

    return payload.stepKey === stepKey && payload.isHeld !== true;
  });

  const newestError = records.findLast(
    (record) =>
      record.kind === 'task.step_errored' &&
      taskStepErroredCodec.decode(record.payload).stepKey === stepKey,
  );

  const newest = interruptions.at(-1);

  return (
    interruptions.length >= 2 &&
    newest !== undefined &&
    (newestError === undefined || newest.sequence > newestError.sequence)
  );
}
