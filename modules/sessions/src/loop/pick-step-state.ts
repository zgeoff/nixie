import type { LogRecord } from '@heynixie/log/records';
import {
  isAnswerToKey,
  modelInputAddedCodec,
  modelMessageCodec,
  modelRequestEndedCodec,
  modelRequestStartedCodec,
  toolFieldsSchema,
} from '@heynixie/models';
import { toolCalledCodec, toolResultCodec } from '@heynixie/tools/records';
import type { CallState, StepState } from './types';

// Takes the thread's records after the last task.step_committed, in sequence order. Only the
// newest request counts, because a step that sends a request has settled every round before it.
export function pickStepState(records: readonly LogRecord[]): StepState {
  const request = records.findLast((record) => record.kind === 'model.request_started');

  if (request === undefined) {
    return { kind: 'needs_request', openRequest: null };
  }

  const isEnded = records.some(
    (record) =>
      record.kind === 'model.request_ended' &&
      modelRequestEndedCodec.decode(record.payload).request === request.sequence,
  );

  const message = records.find(
    (record) =>
      record.kind === 'model.message' &&
      modelMessageCodec.decode(record.payload).request === request.sequence,
  );

  if (isEnded) {
    return { kind: 'needs_request', openRequest: null };
  }

  if (message === undefined) {
    return { kind: 'needs_request', openRequest: request.sequence };
  }

  // A compaction's message opens a new transcript, and the turn's request comes after it.
  if (modelRequestStartedCodec.decode(request.payload).purpose === 'compaction') {
    return { kind: 'needs_request', openRequest: null };
  }

  const calls = collectCallStates(message, records);

  return calls.every((call) => call.isAnswered)
    ? { kind: 'needs_commit', message: message.sequence }
    : {
        kind: 'open_round',
        message: message.sequence,
        calls: calls.map((call) => ({
          callKey: call.callKey,
          intent: call.intent,
          result: call.result,
        })),
      };
}

interface CallFacts extends CallState {
  readonly isAnswered: boolean;
}

// The payload's count of calls stays readable after a forget removes the message's key, so a call
// of such a message is still found. A call is answered once its input record exists, as the input
// that goes to the model counts it.
function collectCallStates(message: LogRecord, records: readonly LogRecord[]): CallFacts[] {
  const count = modelMessageCodec.decode(message.payload).calls;

  return Array.from({ length: count }, (_, place) => {
    const callKey = `${message.sequence}:${place}`;
    const intent = findIntent(records, callKey);
    const input = findToolInput(records, callKey);
    const inputResult = input === undefined ? undefined : input.result;

    return {
      callKey,
      intent: intent === undefined ? null : intent.sequence,
      result: inputResult ?? findResultSequence(records, intent),
      isAnswered: input !== undefined,
    };
  });
}

function findIntent(records: readonly LogRecord[], callKey: string): LogRecord | undefined {
  return records.find(
    (record) =>
      record.kind === 'tool_called' && toolCalledCodec.decode(record.payload).callKey === callKey,
  );
}

function findToolInput(
  records: readonly LogRecord[],
  callKey: string,
): { readonly result: number | undefined } | undefined {
  for (const record of records) {
    if (record.kind === 'model.input_added') {
      const payload = modelInputAddedCodec.decode(record.payload);

      if (payload.source === 'tool' && payload.callKey === callKey && isAnswer(record, callKey)) {
        return { result: payload.result };
      }
    }
  }

  return undefined;
}

// An input record whose key a forget removed still answers the call its payload names, because
// nothing is left to check it against.
function isAnswer(record: LogRecord, callKey: string): boolean {
  if (record.erasable.status !== 'readable') {
    return true;
  }

  return isAnswerToKey(callKey, toolFieldsSchema.parse(record.erasable.fields).messages);
}

// A tool_result answers the tool_called record that holds the same call ID.
function findResultSequence(
  records: readonly LogRecord[],
  intent: LogRecord | undefined,
): number | null {
  if (intent === undefined) {
    return null;
  }

  const callID = toolCalledCodec.decode(intent.payload).callID;

  const result = records.find(
    (record) =>
      record.kind === 'tool_result' && toolResultCodec.decode(record.payload).callID === callID,
  );

  return result === undefined ? null : result.sequence;
}
