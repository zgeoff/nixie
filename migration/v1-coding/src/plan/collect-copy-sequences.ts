import { z } from 'zod';
import type { V1CodingRecord } from '../types.ts';
import { V1_PAYLOADS } from './v1-payloads.ts';

interface CopiedSession {
  readonly taskIDs: ReadonlySet<string>;
  readonly shortID: string | null;
}

// The v1 records that hold a session's words: all that is sealed on its tasks' threads, what those
// tasks told others, and the calls of the coding tools that name it, with their results and the cards that asked you about them.
export function collectCopySequences(
  records: readonly V1CodingRecord[],
  session: CopiedSession,
): readonly number[] {
  const callSequences = new Set(
    records
      .filter((record) => record.kind === 'action.queued' && isOnThread(record, session))
      .map((record) => V1_PAYLOADS.queued.parse(record.payload).callSequence),
  );

  const calls = records.filter(
    (record) =>
      record.kind === 'tool_called' &&
      (callSequences.has(record.sequence) || isCallAbout(record, session)),
  );

  const sequences = new Set(calls.map((call) => call.sequence));
  const callIDs = new Set(calls.map((call) => V1_PAYLOADS.toolCall.parse(call.payload).callID));

  const isCopy = (record: V1CodingRecord): boolean =>
    isOnThread(record, session) ||
    sequences.has(record.sequence) ||
    (record.kind === 'policy.action_proposed' &&
      sequences.has(V1_PAYLOADS.proposed.parse(record.payload).callSequence)) ||
    (record.kind === 'task_message' &&
      session.taskIDs.has(V1_PAYLOADS.message.parse(record.payload).from)) ||
    (record.kind === 'tool_result' &&
      callIDs.has(V1_PAYLOADS.toolCall.parse(record.payload).callID));

  return records
    .filter((record) => record.isSealed && isCopy(record))
    .map((record) => record.sequence);
}

function isOnThread(record: V1CodingRecord, session: CopiedSession): boolean {
  return record.thread !== null && session.taskIDs.has(record.thread);
}

const callFields = z.object({
  input: z.object({ task: z.string().optional(), session: z.string().optional() }),
});

function isCallAbout(call: V1CodingRecord, session: CopiedSession): boolean {
  const input = callFields.safeParse(call.fields).data?.input;

  return (
    (input?.task !== undefined && session.taskIDs.has(input.task)) ||
    (input?.session !== undefined && input.session === session.shortID)
  );
}
