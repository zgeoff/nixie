import { CONTEXT_SUBJECT_TYPE } from '@heynixie/conversation';
import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { LOOP_KINDS, THREAD_SUBJECT_TYPE } from '@heynixie/model-loop';
import type {
  ClearedOpen,
  CompactedOpen,
  CompactedPayload,
  CursorOpen,
} from '@heynixie/model-loop';
import type { LoopPlan } from './types.ts';

// The v1 conversation thread, and the loop thread that carries it on.
export const CONVERSATION_THREAD_ID = 'conversation';

interface BuildOptions {
  readonly systemID: string;
  readonly newID: () => string;
}

// The summary after a cursor at the newest message it covers, a cursor at the newest message, then
// a clear that renews the thread before its next request. v1 summaries hold words from every kind of
// record, so the summary is untraced and copies the context any imported message's forget erases.
export function buildLoopEvents(plan: LoopPlan, options: BuildOptions): ImportRecord[] {
  const last = plan.last;
  const summary = plan.summary;

  if (last === null && summary === null) {
    return [];
  }

  const context = { type: CONTEXT_SUBJECT_TYPE, id: CONVERSATION_THREAD_ID };
  const records: ImportRecord[] = [];

  const append = (kind: string, open: JsonObject, payload: JsonObject, atMs: number) => {
    records.push({
      eventID: options.newID(),
      atMs,
      actorID: options.systemID,
      kind,
      subject: { type: THREAD_SUBJECT_TYPE, id: CONVERSATION_THREAD_ID },
      references: kind === LOOP_KINDS.compacted ? [{ role: 'copies', target: context }] : [],
      open,
      content: { kind: 'present', payload },
    });
  };

  if (summary !== null) {
    if (summary.throughMessageID !== null) {
      const cursor = { messageID: summary.throughMessageID } satisfies CursorOpen;

      append(LOOP_KINDS.cursor, cursor, {}, summary.atMs);
    }

    const compacted = {
      turnID: null,
      requestID: null,
      covers: [context],
      unlinked: true,
    } satisfies CompactedOpen;

    const words = { summary: summary.text } satisfies CompactedPayload;

    append(LOOP_KINDS.compacted, compacted, words, summary.atMs);
  }

  if (last !== null && last.messageID !== summary?.throughMessageID) {
    append(LOOP_KINDS.cursor, { messageID: last.messageID } satisfies CursorOpen, {}, last.atMs);
  }

  const cleared = { reason: 'import', forgetSeq: null, untracedSummaries: 0 } satisfies ClearedOpen;

  append(LOOP_KINDS.cleared, cleared, {}, Math.max(last?.atMs ?? 0, summary?.atMs ?? 0));

  return records;
}
