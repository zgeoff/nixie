import { field, parseStored } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { z } from 'zod';
import { TOOL_USE_KEPT_KIND } from '../constants.ts';
import { pickPlainText } from '../stretch/pick-plain-text.ts';
import { readStretchMessages } from '../stretch/read-stretch-messages.ts';
import type { EntryPlace, MomentOwnTables, MomentParts, MomentScope, Stretch } from '../types.ts';
import { cutEntry } from './cut-entry.ts';
import type { MomentEntry, ToolUseEntry } from './entry-output.ts';
import { measureJSON } from './measure-json.ts';
import { toMessageEntry } from './to-message-entry.ts';

export interface EntriesRequest {
  readonly momentID: string;

  readonly stretch: Stretch;

  // The place to go on after, or null from the start.
  readonly after: EntryPlace | null;
  readonly includesToolUses: boolean;

  // The thread that reads, or null for the user.
  readonly readerID: string | null;
  readonly action: ActionOrigin;

  // The room that the entries have, commas included.
  readonly maxBytes: number;

  // Whether nothing else is on the page, so the first entry goes on it even when it has to be cut.
  readonly isFirstForced: boolean;
}

export interface EntriesPage {
  readonly entries: readonly MomentEntry[];

  // The place of the last entry shown, or the one before the first, when more is left.
  readonly next: EntryPlace | null;
}

// Below every position that an entry has.
const FIRST_POSITION = -999_999_999;

// The next messages and tool uses in the order they happened, as many as fit.
export async function readMomentEntries(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  request: EntriesRequest,
): Promise<EntriesPage> {
  const entries: MomentEntry[] = [];
  let used = 0;

  // An imported tool use can stand before the first message, at the same place in the log.
  let shown = request.after ?? { seq: request.stretch.firstSeq, position: FIRST_POSITION };

  for (;;) {
    const batch = await readBatch(tx, parts, request, shown);

    for (const placed of batch.placed) {
      const whole = await placed.readEntry();

      const room = request.maxBytes - used - 1;
      const isFitting = measureJSON(whole) <= room;

      if (!isFitting && (entries.length > 0 || !request.isFirstForced)) {
        return { entries, next: shown };
      }

      // Only a model's page has a limit it can't go past. The user reads and exports every word.
      const entry = isFitting || request.readerID === null ? whole : cutEntry(whole, room);

      entries.push(entry);

      used += measureJSON(entry) + 1;
      shown = placed.place;
    }

    if (batch.reached === null) {
      return { entries, next: null };
    }

    shown = batch.reached;
  }
}

interface PlacedEntry {
  readonly place: EntryPlace;

  // Words the entry, which only a shown one needs.
  readonly readEntry: () => Promise<MomentEntry>;
}

interface Batch {
  readonly placed: readonly PlacedEntry[];
  readonly reached: EntryPlace | null;
}

const TOOL_USE_BATCH = 50;

// Reads some of each kind, and keeps those up to the place that both reads reached.
async function readBatch(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  request: EntriesRequest,
  after: EntryPlace,
): Promise<Batch> {
  const messages = await readStretchMessages(tx.wired, parts.options, {
    ...request.stretch,

    // A message stands at position 0 of its place.
    firstSeq: after.position < 0 ? after.seq : after.seq + 1,
  });

  const toolUses = request.includesToolUses ? await readToolUseRows(tx, request, after) : [];
  const lastToolUse = toolUses.at(-1);

  const reached = [
    ...(messages.reachedSeq === null ? [] : [{ seq: messages.reachedSeq, position: 0 }]),
    ...(lastToolUse === undefined || toolUses.length < TOOL_USE_BATCH
      ? []
      : [{ seq: lastToolUse.seq, position: lastToolUse.position }]),
  ]
    .toSorted((one, other) => comparePlaces(one, other))
    .at(0);

  const words = await tx.readPayloads(toolUses.map((row) => row.event_id));

  const placed: PlacedEntry[] = [
    ...messages.messages.map((message) => ({
      place: { seq: message.seq, position: 0 },
      readEntry: () => readMessageEntry(tx, parts, message, request.readerID),
    })),
    ...toolUses.map((row) => ({
      place: { seq: row.seq, position: row.position },
      readEntry: () => {
        const opened = words.get(row.event_id);
        const payload = opened?.kind === 'present' ? opened.payload : null;

        return readToolUseEntry(tx, parts, toToolUseEntry(row, payload), request.action);
      },
    })),
  ];

  return {
    placed: placed
      .filter((one) => reached === undefined || comparePlaces(one.place, reached) <= 0)
      .toSorted((one, other) => comparePlaces(one.place, other.place)),
    reached: reached ?? null,
  };
}

function readToolUseRows(tx: ReadTx<MomentScope>, request: EntriesRequest, after: EntryPlace) {
  return tx.db
    .selectFrom('moments_tool_uses')
    .selectAll()
    .where('moment_id', '=', request.momentID)
    .where((eb) =>
      eb.or([
        eb('seq', '>', after.seq),
        eb.and([eb('seq', '=', after.seq), eb('position', '>', after.position)]),
      ]),
    )
    .where('seq', '<=', request.stretch.lastSeq)
    .orderBy('seq')
    .orderBy('position')
    .limit(TOOL_USE_BATCH)
    .execute();
}

function comparePlaces(one: EntryPlace, other: EntryPlace): number {
  return one.seq - other.seq || one.position - other.position;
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

async function readToolUseEntry(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  entry: ToolUseEntry,
  action: ActionOrigin,
): Promise<MomentEntry> {
  const linked = parts.options.linked;

  return linked === null
    ? entry
    : { ...entry, result: await linked.readResult(tx.wired, action, entry) };
}

const actionID = field.id('kernel.action');
const storedWords = z.object({ input: z.string().nullable(), result: z.string().nullable() });

function toToolUseEntry(row: MomentOwnTables['moments_tool_uses'], payload: unknown): ToolUseEntry {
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
