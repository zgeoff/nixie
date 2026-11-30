import { readExpiredSequences } from '@heynixie/log/erasure';
import type {
  JSONObject,
  Log,
  LogRecord,
  LogTables,
  RecordKind,
  RecordWithChanges,
} from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { readVoidedReplies } from '@heynixie/models';
import { renderImageMarkers, renderOwnerText } from '@heynixie/sessions/memory';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { formatToolEntry } from '../tool/format-tool-entry';
import { readToolShortIDs } from '../tool/read-tool-short-ids';
import { conversationKinds } from '../utils/conversation-kinds';
import type { ShortIDLookup } from '../utils/key/swapped-keys';

export interface LogPageQuery {
  readonly thread: string;

  readonly after: number;

  readonly from: number | null;

  readonly to: number | null;

  readonly words: readonly string[];

  // only the entries of this role; every role when absent
  readonly role?: 'owner' | 'assistant' | 'tool';
  readonly limit: number;

  readonly scanLimit: number;
}

export interface LogEntry {
  readonly sequence: number;
  readonly role: 'owner' | 'assistant' | 'tool' | 'task';
  readonly recordedAt: number;
  readonly text: string | null;
  readonly isCut: boolean;

  // the entry's text went because it grew old, not because it was forgotten
  readonly isExpired?: true;

  // the sequence of the tool call that a tool result answers
  readonly callSequence?: number;
}

export interface LogPage {
  readonly entries: readonly LogEntry[];
  readonly next: number | null;
}

export interface LogPageRead extends LogPage {
  // how many records the read decrypted
  readonly scanned: number;

  // the recording times of the first and the last record the read decrypted, or null when it read none
  readonly searched: { readonly fromAt: number; readonly throughAt: number } | null;
}

// taskNames maps a task ID to its name, for the line of a task's message.
export async function readLogPage(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: LogPageQuery,
  taskNames: ReadonlyMap<string, string> = new Map(),
): Promise<LogPage> {
  const read = await readLogPageWithSpan(log, query, taskNames);

  return { entries: read.entries, next: read.next };
}

// A page with how many records the read decrypted and the span of their recording times.
export async function readLogPageWithSpan(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: LogPageQuery,
  taskNames: ReadonlyMap<string, string>,
): Promise<LogPageRead> {
  const bounds = await readSequenceBounds(log, query);

  if (bounds === null) {
    return { entries: [], next: null, scanned: 0, searched: null };
  }

  const scan = await readPageEntries(log, query, bounds, taskNames);

  return {
    entries: scan.entries,
    next: scan.after >= bounds.through ? null : scan.after,
    scanned: scan.scanned,
    searched: scan.searched,
  };
}

export interface LogEntryQuery {
  readonly thread: string;
  readonly sequence: number;
}

// The whole entry, with no clip, or null when the run's thread holds no such entry to show.
// taskNames maps a task ID to its name, for the line of a task's message.
export async function readLogEntry(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: LogEntryQuery,
  taskNames: ReadonlyMap<string, string> = new Map(),
): Promise<LogEntry | null> {
  const [read] = await readRecords(log, {
    afterSequence: query.sequence - 1,
    beforeSequence: query.sequence + 1,
    thread: query.thread,
    kinds: entryKinds,
    limit: 1,
  });

  if (read === undefined) {
    return null;
  }

  const voided = await readVoidedReplies(log.writer.db, [read.record.sequence]);

  if (voided.has(read.record.sequence) || !isShownRecord(read.record)) {
    return null;
  }

  const lookup = await readToolShortIDs(log, [read.record]);
  const expired = await readExpiredShredded(log, [read.record]);

  return markExpired(buildScannedEntry(read.record, lookup, taskNames).entry, expired);
}

const entryKinds: readonly RecordKind[] = [
  ...conversationKinds,
  'tool_result',
  'action.outcome',
  'task_message',
];

function pickPageKinds(query: LogPageQuery): readonly RecordKind[] {
  return match(query.role)
    .with(undefined, () => entryKinds)
    .with('owner', () => ['owner_message' as const])
    .with('assistant', () => ['model.reply' as const])
    .with('tool', () => ['tool_result' as const, 'action.outcome' as const])
    .exhaustive();
}

interface SequenceBounds {
  readonly after: number;
  readonly through: number;
}

async function readSequenceBounds(
  log: Pick<Log, 'writer'>,
  query: LogPageQuery,
): Promise<SequenceBounds | null> {
  const row = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((eb) => [eb.fn.min('sequence').as('first'), eb.fn.max('sequence').as('last')])
    .where('thread', '=', query.thread)
    .where('kind', 'in', pickPageKinds(query))
    .where('sequence', '>', query.after)
    .$if(query.from !== null, (select) => select.where('recorded_at', '>=', query.from ?? 0))
    .$if(query.to !== null, (select) => select.where('recorded_at', '<', query.to ?? 0))
    .executeTakeFirst();

  if (row?.first === null || row?.first === undefined || row.last === null) {
    return null;
  }

  return { after: row.first - 1, through: row.last };
}

interface PageScan {
  readonly entries: readonly LogEntry[];

  readonly after: number;
  readonly scanned: number;
  readonly searched: LogPageRead['searched'];
}

const batchSize = 100;

async function readPageEntries(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: LogPageQuery,
  bounds: SequenceBounds,
  taskNames: ReadonlyMap<string, string>,
): Promise<PageScan> {
  const words = query.words.map((word) => normalizeSearchText(word)).filter((word) => word !== '');
  let scan: PageScan = { entries: [], after: bounds.after, scanned: 0, searched: null };

  while (
    scan.entries.length < query.limit &&
    scan.scanned < query.scanLimit &&
    scan.after < bounds.through
  ) {
    const batch = await readRecords(log, {
      afterSequence: scan.after,
      beforeSequence: bounds.through + 1,
      thread: query.thread,
      kinds: pickPageKinds(query),
      limit: Math.min(batchSize, query.scanLimit - scan.scanned),
    });

    const lookup = await readToolShortIDs(
      log,
      batch.map((read) => read.record),
    );

    const voided = await readVoidedReplies(
      log.writer.db,
      batch
        .filter((read) => read.record.kind === 'model.reply')
        .map((read) => read.record.sequence),
    );

    const expired = await readExpiredShredded(
      log,
      batch.map((read) => read.record),
    );

    scan =
      batch.length === 0
        ? { ...scan, after: bounds.through }
        : buildNextScan(scan, batch, { query, words, lookup, taskNames, voided, expired });
  }

  return scan;
}

// An action that the runner settled keeps the connector's result on its outcome, which no tool
// result holds. An action that ran inside the turn has a tool result of its own, so its outcome
// shows nothing more.
function isShownRecord(record: LogRecord): boolean {
  return (
    record.kind !== 'action.outcome' ||
    (typeof record.payload['resultSequence'] !== 'number' && record.erasable.status !== 'none')
  );
}

function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en-US').trim();
}

interface EntryFilter {
  readonly query: LogPageQuery;
  readonly words: readonly string[];
  readonly lookup: ShortIDLookup;
  readonly taskNames: ReadonlyMap<string, string>;

  // the replies of an attempt that kept none, which no page shows
  readonly voided: ReadonlyMap<number, unknown>;

  // the shredded records whose key left by expiry
  readonly expired: ReadonlySet<number>;
}

function buildNextScan(
  scan: PageScan,
  batch: readonly RecordWithChanges[],
  filter: EntryFilter,
): PageScan {
  const next = {
    entries: [...scan.entries],
    after: scan.after,
    scanned: scan.scanned,
    searched: scan.searched,
  };

  for (const read of batch) {
    if (next.entries.length === filter.query.limit) {
      break;
    }

    next.after = read.record.sequence;
    next.scanned += 1;

    const recordedAt = read.record.recordedAt.getTime();

    next.searched = {
      fromAt: next.searched?.fromAt ?? recordedAt,
      throughAt: recordedAt,
    };

    if (filter.voided.has(read.record.sequence) || !isShownRecord(read.record)) {
      continue;
    }

    const item = buildScannedEntry(read.record, filter.lookup, filter.taskNames);
    const entry = markExpired(item.entry, filter.expired);

    if (isInRange(entry, filter.query) && hasEveryWord(item.plain, filter.words)) {
      next.entries.push(toShownEntry(entry));
    }
  }

  return next;
}

function readExpiredShredded(
  log: Pick<Log, 'writer'>,
  records: readonly LogRecord[],
): Promise<ReadonlySet<number>> {
  return readExpiredSequences(
    log,
    records
      .filter((record) => record.erasable.status === 'shredded')
      .map((record) => record.sequence),
  );
}

function markExpired(entry: LogEntry, expired: ReadonlySet<number>): LogEntry {
  return expired.has(entry.sequence) ? { ...entry, isExpired: true } : entry;
}

interface ScannedEntry {
  readonly entry: LogEntry;
  readonly plain: string | null;
}

const spanFields = z.object({ start: z.int(), end: z.int(), source: z.string() });
const ownerFields = z.object({ text: z.string(), spans: z.array(spanFields).optional() });

function buildScannedEntry(
  record: LogRecord,
  lookup: ShortIDLookup,
  taskNames: ReadonlyMap<string, string>,
): ScannedEntry {
  const base = { sequence: record.sequence, recordedAt: record.recordedAt.getTime(), isCut: false };
  const fields = record.erasable.status === 'readable' ? record.erasable.fields : null;

  if (record.kind === 'owner_message') {
    const parsed = ownerFields.safeParse(fields);
    const plain = parsed.success ? parsed.data.text : null;

    return {
      entry: { ...base, role: 'owner', text: plain === null ? null : renderOwnerEntry(record) },
      plain,
    };
  }

  if (record.kind === 'task_message') {
    const text = renderTaskMessageText(record, fields, taskNames);

    return { entry: { ...base, role: 'task', text }, plain: text };
  }

  const text = formatEntryText(record, fields, lookup);

  const callSequence =
    record.kind === 'tool_result' && record.parent !== null ? { callSequence: record.parent } : {};

  return {
    entry: {
      ...base,
      role: record.kind === 'model.reply' ? 'assistant' : 'tool',
      text,
      ...callSequence,
    },
    plain: text,
  };
}

function renderOwnerEntry(record: LogRecord): string {
  return [renderOwnerText(record), ...renderImageMarkers(record)].join('\n');
}

const taskMessageFields = z.object({ body: z.string() });
const taskMessageHeader = z.object({ kind: z.string(), messageID: z.string(), from: z.string() });

// A message that was forgotten has no body, so its entry keeps its place and shows no text.
function renderTaskMessageText(
  record: LogRecord,
  fields: JSONObject | null,
  taskNames: ReadonlyMap<string, string>,
): string | null {
  const body = taskMessageFields.safeParse(fields);
  const header = taskMessageHeader.safeParse(record.payload);

  if (!body.success || !header.success) {
    return null;
  }

  const head = header.data;
  const name = taskNames.get(head.from);
  const sender = name === undefined ? head.from : `${name} (${head.from})`;

  return `${head.kind} ${head.messageID} from task ${sender}\n${body.data.body}`;
}

function formatEntryText(
  record: LogRecord,
  fields: JSONObject | null,
  lookup: ShortIDLookup,
): string | null {
  if (record.kind === 'model.reply') {
    return parseReplyText(fields);
  }

  if (record.kind === 'action.outcome') {
    return fields === null ? null : formatOutcomeEntry(record, fields, lookup);
  }

  return fields === null ? null : formatToolEntry(record, fields, lookup);
}

const outcomeHeader = z.object({ tool: z.string(), actionID: z.string(), status: z.string() });

function formatOutcomeEntry(record: LogRecord, fields: JSONObject, lookup: ShortIDLookup): string {
  const header = outcomeHeader.safeParse(record.payload);
  const body = formatToolEntry(record, fields, lookup);

  return header.success
    ? `${header.data.tool} \`${header.data.actionID}\` ${header.data.status}: ${body}`
    : body;
}

const replyFields = z.object({ text: z.string() });

function parseReplyText(fields: JSONObject | null): string | null {
  const parsed = replyFields.safeParse(fields);

  return parsed.success ? parsed.data.text : null;
}

// A record's time can step back past a clock change, so each entry is checked against the range.
function isInRange(entry: LogEntry, query: LogPageQuery): boolean {
  return (
    (query.from === null || entry.recordedAt >= query.from) &&
    (query.to === null || entry.recordedAt < query.to)
  );
}

function hasEveryWord(plain: string | null, words: readonly string[]): boolean {
  if (words.length === 0) {
    return true;
  }

  if (plain === null) {
    return false;
  }

  const text = normalizeSearchText(plain);

  return words.every((word) => text.includes(word));
}

const textLimit = 2000;

function toShownEntry(entry: LogEntry): LogEntry {
  if (entry.text === null || entry.text.length <= textLimit) {
    return entry;
  }

  return { ...entry, text: entry.text.slice(0, textLimit), isCut: true };
}
