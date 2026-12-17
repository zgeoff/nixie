import type { JsonObject } from '@heynixie/events';
import type { HistoryEvent, ImportedMessage, LoopPlan } from './types.ts';

export const SUMMARY_V1_KIND = 'model.session_summarized';

// The conversation's newest summary and the newest message, so the loop starts where v1 stopped. A
// summary that v1 forgot, or one older than a forgotten one, is left behind: v1 dropped every
// summary on each forget, so an erased newest summary means v1 had none to open with.
export function collectLoopPlan(
  history: readonly HistoryEvent[],
  messages: readonly ImportedMessage[],
): LoopPlan {
  const newest = history
    .filter((event) => event.v1Kind === SUMMARY_V1_KIND)
    .toSorted((left, right) => left.v1Sequence - right.v1Sequence)
    .at(-1);

  const last = messages.at(-1) ?? null;

  if (newest === undefined || newest.content.kind === 'erased') {
    return { summary: null, last };
  }

  const summary = parseSummary(newest, newest.content.payload);

  const sequences = new Map(history.map((event) => [event.eventID, event.v1Sequence]));

  const through = messages.findLast(
    (message) => (sequences.get(message.messageID) ?? Infinity) <= summary.throughSequence,
  );

  return {
    summary: {
      text: summary.text,
      atMs: newest.atMs,
      throughMessageID: through?.messageID ?? null,
      eventID: newest.eventID,
    },
    last,
  };
}

function parseSummary(
  event: HistoryEvent,
  payload: JsonObject | null,
): { text: string; throughSequence: number } {
  // v1 sealed a summary's words as text, as its own summary reader reads them.
  const text = pickObject(payload?.['fields'])?.['text'];
  const throughSequence = pickObject(payload?.['payload'])?.['throughSequence'];

  if (typeof text !== 'string' || typeof throughSequence !== 'number') {
    throw new TypeError(
      `v1 record ${String(event.v1Sequence)} (${SUMMARY_V1_KIND}) has no summary or throughSequence to import`,
    );
  }

  return { text, throughSequence };
}

function pickObject(value: unknown): JsonObject | null {
  return isJsonObject(value) ? value : null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
