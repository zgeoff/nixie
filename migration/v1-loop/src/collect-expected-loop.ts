import { SUMMARY_V1_KIND } from './collect-loop-plan.ts';

// One v1 records row on the conversation thread, as the source holds it.
export interface V1ThreadRow {
  readonly sequence: number;
  readonly recordedAtMs: number;
  readonly kind: string;

  // v1's plain payload, as JSON text.
  readonly payload: string;
}

interface V1Place {
  readonly sequence: number;
  readonly atMs: number;
}

// What the import must hold, by v1 sequence, read from the source rows and never from the staged
// events that run planned from.
export interface ExpectedLoop {
  readonly summary: (V1Place & { readonly through: V1Place | null }) | null;
  readonly last: V1Place | null;
}

const MESSAGE_KINDS: ReadonlySet<string> = new Set([
  'owner_message',
  'model.reply',
  'task_message',
]);

// The newest message v1 showed, and its newest summary with the newest message that summary
// covers. A reply a void took back was never shown, so it is no message.
export function collectExpectedLoop(rows: readonly V1ThreadRow[]): ExpectedLoop {
  const voided = new Set(
    rows.flatMap((row) => {
      const replySequence =
        row.kind === 'model.reply_voided' ? parsePayload(row)['replySequence'] : null;

      return typeof replySequence === 'number' ? [replySequence] : [];
    }),
  );

  const messages = rows
    .filter((row) => MESSAGE_KINDS.has(row.kind) && !voided.has(row.sequence))
    .toSorted((left, right) => left.sequence - right.sequence)
    .map((row) => ({ sequence: row.sequence, atMs: row.recordedAtMs }));

  const newest = rows
    .filter((row) => row.kind === SUMMARY_V1_KIND)
    .toSorted((left, right) => left.sequence - right.sequence)
    .at(-1);

  const last = messages.at(-1) ?? null;

  if (newest === undefined) {
    return { summary: null, last };
  }

  const throughSequence = parsePayload(newest)['throughSequence'];

  if (typeof throughSequence !== 'number') {
    throw new TypeError(
      `v1 record ${String(newest.sequence)} (${SUMMARY_V1_KIND}) names no throughSequence`,
    );
  }

  return {
    summary: {
      sequence: newest.sequence,
      atMs: newest.recordedAtMs,
      through: messages.findLast((message) => message.sequence <= throughSequence) ?? null,
    },
    last,
  };
}

function parsePayload(row: V1ThreadRow): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(row.payload);

  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? Object.fromEntries(Object.entries(parsed))
    : {};
}
