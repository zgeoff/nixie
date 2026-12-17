import { COPIED_FROM_ROLE, EVENT_TARGET_TYPE } from '@heynixie/conversation';
import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { LOOP_KINDS, LOOP_THREAD_TYPE } from '@heynixie/model-loop/import';
import type {
  ClearedClear,
  CompactedClear,
  CompactedPayload,
  CursorClear,
} from '@heynixie/model-loop/import';
import type { LoopPlan } from './types.ts';

export interface LoopEventOptions {
  // The loop thread that carries v1's conversation on, the conversation importer's thread ID.
  readonly threadID: string;
  readonly systemID: string;
  readonly newID: () => string;
}

interface EventParts {
  readonly clear: JsonObject;
  readonly payload: JsonObject;
  readonly references?: Reference[];
}

// A cursor at the newest message the summary covers, the summary, a cursor at the newest message,
// then a clear that renews the thread before its first request. The renewal sends the summary and
// the messages after its cursor, read again from the conversation.
export function buildLoopEvents(plan: LoopPlan, options: LoopEventOptions): ImportRecord[] {
  const last = plan.last;
  const summary = plan.summary;

  if (last === null && summary === null) {
    return [];
  }

  const records: ImportRecord[] = [];

  const append = (kind: string, parts: EventParts, atMs: number): void => {
    records.push({
      eventID: options.newID(),
      atMs,
      actorID: options.systemID,
      kind,
      subject: { type: LOOP_THREAD_TYPE, id: options.threadID },
      clear: parts.clear,
      references: parts.references ?? [],
      content: { kind: 'present', payload: parts.payload },
    });
  };

  if (summary !== null && summary.throughMessageID !== null) {
    const cursor = { messageID: summary.throughMessageID } satisfies CursorClear;

    append(LOOP_KINDS.cursor, { clear: { ...cursor }, payload: {} }, summary.atMs);
  }

  if (summary !== null) {
    const compacted = { turnID: null, requestID: null } satisfies CompactedClear;
    const words = { summary: summary.text } satisfies CompactedPayload;

    // The summary names the v1 record it copies, as every imported copy does, so forgetting the
    // transcript forgets that record too.
    const source = {
      role: COPIED_FROM_ROLE,
      target: { type: EVENT_TARGET_TYPE, id: summary.eventID },
    };

    append(
      LOOP_KINDS.compacted,
      { clear: { ...compacted }, payload: { ...words }, references: [source] },
      summary.atMs,
    );
  }

  if (last !== null && last.messageID !== summary?.throughMessageID) {
    const cursor = { messageID: last.messageID } satisfies CursorClear;

    append(LOOP_KINDS.cursor, { clear: { ...cursor }, payload: {} }, last.atMs);
  }

  const cleared = { reason: 'import' } satisfies ClearedClear;

  append(
    LOOP_KINDS.cleared,
    { clear: { ...cleared }, payload: {} },
    Math.max(last?.atMs ?? 0, summary?.atMs ?? 0),
  );

  return records;
}
