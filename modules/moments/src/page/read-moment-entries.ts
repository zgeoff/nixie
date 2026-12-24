import { field, parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { z } from 'zod';
import { TOOL_USE_KEPT_KIND } from '../constants.ts';
import { pickPlainText } from '../stretch/pick-plain-text.ts';
import { readStretchMessages } from '../stretch/read-stretch-messages.ts';
import type { MomentOwnTables, MomentParts, MomentScope, Stretch } from '../types.ts';
import { cutEntry } from './cut-entry.ts';
import type { MomentEntry } from './entry-output.ts';
import { measureJSON } from './measure-json.ts';
import { toMessageEntry } from './to-message-entry.ts';

export interface EntriesRequest {
  readonly momentID: string;

  // What is left of the stretch, from the first place not shown yet.
  readonly left: Stretch;
  readonly includesToolUses: boolean;

  // The thread that reads, or null for the user.
  readonly readerID: string | null;

  // The room that the entries have, commas included.
  readonly maxBytes: number;

  // Whether nothing else is on the page, so the first entry goes on it even when it has to be cut.
  readonly isFirstForced: boolean;
}

export interface EntriesPage {
  readonly entries: readonly MomentEntry[];

  // The place of the last entry shown, or of the one before the first, when more is left.
  readonly nextSeq: number | null;
}

// The next messages and tool uses in the order they happened, as many as fit.
export async function readMomentEntries(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  request: EntriesRequest,
): Promise<EntriesPage> {
  const entries: MomentEntry[] = [];
  let used = 0;
  let shownSeq = request.left.firstSeq - 1;
  let firstSeq = request.left.firstSeq;

  for (;;) {
    const batch = await readBatch(tx, parts, request, firstSeq);

    for (const placed of batch.placed) {
      const whole = await placed.readEntry();

      const room = request.maxBytes - used - 1;
      const isFitting = measureJSON(whole) <= room;

      if (!isFitting && (entries.length > 0 || !request.isFirstForced)) {
        return { entries, nextSeq: shownSeq };
      }

      const entry = isFitting ? whole : cutEntry(whole, room);

      entries.push(entry);

      used += measureJSON(entry) + 1;
      shownSeq = placed.seq;
    }

    if (batch.reachedSeq === null) {
      return { entries, nextSeq: null };
    }

    firstSeq = batch.reachedSeq + 1;
  }
}

interface PlacedEntry {
  readonly seq: number;

  // Words the entry, which only a shown one needs.
  readonly readEntry: () => Promise<MomentEntry>;
}

interface Batch {
  readonly placed: readonly PlacedEntry[];
  readonly reachedSeq: number | null;
}

const TOOL_USE_BATCH = 50;

// Reads some of each kind, and keeps those before the place that both reads reached.
async function readBatch(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  request: EntriesRequest,
  firstSeq: number,
): Promise<Batch> {
  const left = { ...request.left, firstSeq };

  const messages = await readStretchMessages(tx.wired, parts.options, left);

  const toolUses = request.includesToolUses
    ? await readToolUseRows(tx, request.momentID, left)
    : [];

  const toolUseSeq = toolUses.length < TOOL_USE_BATCH ? null : (toolUses.at(-1)?.seq ?? null);
  const reached = [messages.reachedSeq, toolUseSeq].filter((seq) => seq !== null);
  const reachedSeq = reached.length === 0 ? null : Math.min(...reached);

  const words = await tx.readPayloads(toolUses.map((row) => row.event_id));

  const placed: PlacedEntry[] = [
    ...messages.messages.map((message) => ({
      seq: message.seq,
      readEntry: () => readMessageEntry(tx, parts, message, request.readerID),
    })),
    ...toolUses.map((row) => ({
      seq: row.seq,
      readEntry: () => {
        const opened = words.get(row.event_id);
        const payload = opened?.kind === 'present' ? opened.payload : null;

        return Promise.resolve(toToolUseEntry(row, payload));
      },
    })),
  ];

  return {
    placed: placed
      .filter((one) => reachedSeq === null || one.seq <= reachedSeq)
      .toSorted((one, other) => one.seq - other.seq),
    reachedSeq,
  };
}

function readToolUseRows(tx: ReadTx<MomentScope>, momentID: string, left: Stretch) {
  return tx.db
    .selectFrom('moments_tool_uses')
    .selectAll()
    .where('moment_id', '=', momentID)
    .where('seq', '>=', left.firstSeq)
    .where('seq', '<=', left.lastSeq)
    .orderBy('seq')
    .limit(TOOL_USE_BATCH)
    .execute();
}

async function readMessageEntry(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  message: RecordedMessage,
  readerID: string | null,
): Promise<MomentEntry> {
  const isPlain = message.state !== 'present' || pickPlainText(message) !== null;

  const words = isPlain
    ? null
    : await parts.options.wordForUser(tx.wired, message, message.threadID);

  return toMessageEntry(message, { readerID, words });
}

const actionID = field.id('kernel.action');
const storedWords = z.object({ input: z.string().nullable(), result: z.string().nullable() });

function toToolUseEntry(row: MomentOwnTables['moments_tool_uses'], payload: unknown): MomentEntry {
  const words =
    payload === null
      ? { input: null, result: null }
      : parseStored(TOOL_USE_KEPT_KIND, storedWords, payload);

  return {
    actionID: row.action_id === null ? null : actionID.parse(row.action_id),
    name: row.name,
    outcome: row.outcome,
    atMs: row.at_ms,
    input: words.input,
    result: words.result,
    isCut: false,
  };
}
