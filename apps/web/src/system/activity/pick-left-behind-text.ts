import { CALL_STAYS_TEXT, PROGRAM_STAYS_TEXT } from '../forget/constants.ts';
import type { WebModule } from '../modules/types.ts';
import { pickProgramModule } from './pick-program-module.ts';
import type { ActionRecord } from './types.ts';

const THREAD_SUBJECT_TYPE = 'threads.thread';

// What a forget of the action leaves in the assistant's transcript, or null when no call of the
// assistant's began it. An action that could not be read counts as a call, so nothing goes unsaid.
export function pickLeftBehindText(
  record: Pick<ActionRecord, 'operation' | 'actorID' | 'cause'> | null,
  youID: string,
  modules: readonly Pick<WebModule<string>, 'name' | 'programOperations'>[],
): string | null {
  if (record === null) {
    return CALL_STAYS_TEXT;
  }

  const isInThread = record.cause.some((subject) => subject.type === THREAD_SUBJECT_TYPE);

  if (record.actorID === youID || !isInThread) {
    return null;
  }

  return pickProgramModule(record.operation, modules) === null
    ? CALL_STAYS_TEXT
    : PROGRAM_STAYS_TEXT;
}
