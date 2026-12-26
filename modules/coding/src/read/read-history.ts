import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { inputPayload } from '../record/input-payload.ts';
import { readHappenedText } from '../state/read-happened-text.ts';
import type { CodingScope, HappenedKind, MessageState } from '../types.ts';

interface HistoryEntry {
  readonly eventID: string;
  readonly what: HappenedKind | `message-${MessageState}`;
  readonly atMs: number;

  // What the session said or you wrote, or null for an entry with no words left.
  readonly text: string | null;
}

interface HistoryPage {
  readonly entries: HistoryEntry[];

  // Where the next page begins, or null on the last.
  readonly next: number | null;
}

const PAGE_EVENTS = 50;

// One page of what a session did and what you wrote to it, newest first, in the order of the log.
export async function readHistory(
  tx: ReadTx<CodingScope>,
  sessionID: string,
  before: number = Number.MAX_SAFE_INTEGER,
): Promise<HistoryPage> {
  const happened = await tx.db
    .selectFrom('coding_history')
    .select(['event_id', 'seq', 'kind', 'at_ms'])
    .where('session_id', '=', sessionID)
    .where('seq', '<', before)
    .orderBy('seq', 'desc')
    .limit(PAGE_EVENTS + 1)
    .execute();

  const messages = await tx.db
    .selectFrom('coding_messages')
    .select(['words_event_id', 'seq', 'state', 'at_ms'])
    .where('session_id', '=', sessionID)
    .where('seq', '<', before)
    .orderBy('seq', 'desc')
    .limit(PAGE_EVENTS + 1)
    .execute();

  const saidTexts = await readHappenedText(
    tx,
    happened.filter((row) => row.kind !== 'lost').map((row) => row.event_id),
  );

  const writtenTexts = await readMessageText(
    tx,
    messages.map((row) => row.words_event_id),
  );

  const found = [
    ...happened.map((row) => ({
      seq: row.seq,
      entry: {
        eventID: row.event_id,
        what: row.kind,
        atMs: row.at_ms,
        text: saidTexts.get(row.event_id) ?? null,
      },
    })),
    ...messages.map((row) => ({
      seq: row.seq,
      entry: {
        eventID: row.words_event_id,
        what: `message-${row.state}` as const,
        atMs: row.at_ms,
        text: writtenTexts.get(row.words_event_id) ?? null,
      },
    })),
  ].toSorted((left, right) => right.seq - left.seq);

  const page = found.slice(0, PAGE_EVENTS);

  return {
    entries: page.map((row) => row.entry),
    next: found.length > PAGE_EVENTS ? (page.at(-1)?.seq ?? null) : null,
  };
}

async function readMessageText(
  tx: ReadTx<CodingScope>,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, string | null>> {
  const payloads = await tx.readPayloads(eventIDs);

  return new Map(
    eventIDs.map((id) => {
      const read = payloads.get(id);

      return [
        id,
        read?.kind === 'present'
          ? parseStored(CODING_KINDS.wordsKept, inputPayload, read.payload).text
          : null,
      ];
    }),
  );
}
