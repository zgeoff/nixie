import type { ExpiredKey, LegacyForget } from '../history/collect-key-states.ts';
import type { V1Attachment, V1FinishedErasure, V1Record } from '../types.ts';
import {
  V1RowError,
  parseAttachmentRow,
  parseInteger,
  parseKeyRow,
  parseRecordRow,
  parseText,
  toRow,
} from './parse-record-row.ts';
import { readV1SchemaVersion } from './read-v1-schema-version.ts';
import type { V1Database } from './types.ts';

// Everything the general importer reads from one stopped v1 source, read once from the private copy.
export interface V1Snapshot {
  readonly schemaVersion: number | null;
  readonly records: readonly V1Record[];
  readonly attachments: readonly V1Attachment[];
  readonly wrappedKeys: ReadonlyMap<string, Uint8Array>;
  readonly finishedErasures: readonly V1FinishedErasure[];
  readonly openErasureIDs: readonly string[];
  readonly legacyForgets: readonly LegacyForget[];
  readonly expiredKeys: readonly ExpiredKey[];
  readonly purgedKeyCount: number;
  readonly pauseCount: number;
  readonly openProposalCount: number;
  readonly openActionCount: number;
  readonly otherTaskCount: number;
  readonly tableRowCounts: ReadonlyMap<string, number>;
}

const settledActionStatuses = ['done', 'failed', 'cancelled'];

export function readV1Snapshot(nixie: V1Database, keys: V1Database): V1Snapshot {
  const tables = nixie
    .all(
      "select name from sqlite_master where type = 'table' and substr(name, 1, 7) <> 'sqlite_' order by name",
    )
    .map((row) => parseText(toRow(row, 'sqlite_master'), 'name'));

  const tableRowCounts = new Map(tables.map((name) => [name, countRows(nixie, name)]));

  const has = (name: string) => tableRowCounts.has(name);

  const records = nixie
    .all('select * from records order by sequence')
    .map((row) => parseRecordRow(row));

  const erasures = readErasures(records);

  return {
    schemaVersion: readV1SchemaVersion(nixie),
    records,
    attachments: nixie
      .all('select * from record_attachments order by sequence, position')
      .map((row) => parseAttachmentRow(row)),
    wrappedKeys: new Map(
      keys
        .all('select key_id, wrapped from record_keys')
        .map((row) => parseKeyRow(row))
        .map((row) => [row.keyID, row.wrapped]),
    ),
    finishedErasures: erasures.finished,
    openErasureIDs: erasures.open,
    legacyForgets: erasures.legacyForgets,
    expiredKeys: has('expired_keys')
      ? nixie.all('select key_id, started_sequence from expired_keys').map((row) => {
          const value = toRow(row, 'expired_keys');

          return {
            keyID: parseText(value, 'key_id'),
            startedSequence: parseInteger(value, 'started_sequence'),
          };
        })
      : [],
    purgedKeyCount: tableRowCounts.get('purged_record_keys') ?? 0,
    pauseCount: tableRowCounts.get('nixie_pause') ?? 0,
    openProposalCount: has('proposals')
      ? countWhere(
          nixie,
          "select count(*) as n from proposals where state in ('pending', 'deferred')",
        )
      : 0,
    openActionCount: has('actions')
      ? countWhere(
          nixie,
          `select count(*) as n from actions where status not in (${settledActionStatuses.map(() => '?').join(', ')})`,
          ...settledActionStatuses,
        )
      : 0,
    otherTaskCount: has('tasks')
      ? countWhere(nixie, 'select count(*) as n from tasks where is_conversation = 0')
      : 0,
    tableRowCounts,
  };
}

function countRows(nixie: V1Database, table: string): number {
  return countWhere(nixie, `select count(*) as n from "${table.replaceAll('"', '""')}"`);
}

function countWhere(nixie: V1Database, text: string, ...params: string[]): number {
  return parseInteger(toRow(nixie.get(text, ...params), 'count'), 'n');
}

function readErasures(records: readonly V1Record[]): {
  readonly finished: V1FinishedErasure[];
  readonly open: string[];
  readonly legacyForgets: LegacyForget[];
} {
  const started = new Map<
    string,
    { readonly sequence: number; readonly payload: Readonly<Record<string, unknown>> }
  >();

  const finished: V1FinishedErasure[] = [];

  for (const record of records) {
    if (record.kind === 'erasure.started') {
      const payload = parsePayload(record);

      started.set(parseText(payload, 'erasureID'), { sequence: record.sequence, payload });
    }
  }

  const finishedIDs = new Set<string>();

  for (const record of records) {
    if (record.kind !== 'erasure.finished') {
      continue;
    }

    const erasureID = parseText(parsePayload(record), 'erasureID');
    const start = started.get(erasureID);

    if (start === undefined || start.sequence > record.sequence) {
      throw new V1RowError(
        `erasure ${erasureID} finished at ${String(record.sequence)} with no start before it`,
      );
    }

    finishedIDs.add(erasureID);

    finished.push({
      erasureID,
      kind: parseText(start.payload, 'kind'),
      startedSequence: start.sequence,
      finishedSequence: record.sequence,
      finishedAtMs: record.recordedAtMs,
      ...readCapturedKeys(start.payload),
      cleanupSequences: readCleanupSequences(start.payload),
      targetID:
        start.payload['targetID'] === undefined || start.payload['targetID'] === null
          ? null
          : parseText(start.payload, 'targetID'),
    });
  }

  const legacy = readLegacyForgets(records, started);

  return {
    finished,
    open: [
      ...[...started.keys()].filter((erasureID) => !finishedIDs.has(erasureID)),
      ...legacy.open.map((sequence) => `record-forget-${String(sequence)}`),
    ],
    legacyForgets: legacy.finished,
  };
}

function parsePayload(record: V1Record): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(record.payload);

  return toRow(parsed, `payload of record ${String(record.sequence)}`);
}

function readCapturedKeys(
  payload: Readonly<Record<string, unknown>>,
): Pick<V1FinishedErasure, 'keyIDs' | 'keyThread' | 'keyFamily'> {
  const capture = toRow(payload['capture'], 'erasure capture');
  const selection = toRow(capture['keys'], 'erasure key selection');
  const cleanupKeys = parseTextList(capture['cleanupKeys'], 'cleanupKeys');
  const ids = 'ids' in selection ? parseTextList(selection['ids'], 'ids') : [];

  return {
    keyIDs: [...ids, ...cleanupKeys],
    keyThread: 'thread' in selection ? parseText(selection, 'thread') : null,
    keyFamily: 'family' in selection ? parseText(selection, 'family') : null,
  };
}

function parseTextList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new V1RowError(`${name} is not a list of text`);
  }

  return value.filter((item): item is string => typeof item === 'string');
}

// v1 cleans the sessions of each record its session cause names; other causes name no record.
function readCleanupSequences(payload: Readonly<Record<string, unknown>>): number[] {
  const capture = toRow(payload['capture'], 'erasure capture');
  const cause = capture['sessionCause'];

  if (cause === undefined) {
    return [];
  }

  const row = toRow(cause, 'erasure session cause');

  return [
    ...('recordSequence' in row ? [parseInteger(row, 'recordSequence')] : []),
    ...parseIntegerList(row['callSequences'], 'callSequences'),
    ...parseIntegerList(row['wakeSequences'], 'wakeSequences'),
  ];
}

function parseIntegerList(value: unknown, name: string): number[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value) || !value.every((item) => Number.isSafeInteger(item))) {
    throw new V1RowError(`${name} is not a list of integers`);
  }

  return value.filter((item): item is number => typeof item === 'number');
}

// The release before erasures forgot a record with `record.forget_started` and `record.forgotten`,
// matched by `recordSequence`. A start with no end, and no `erasure.started` that resumed it, is an
// open forget.
function readLegacyForgets(
  records: readonly V1Record[],
  started: ReadonlyMap<string, { readonly payload: Readonly<Record<string, unknown>> }>,
): { readonly finished: LegacyForget[]; readonly open: number[] } {
  const finished = records
    .filter((record) => record.kind === 'record.forgotten')
    .map((record) => ({
      recordSequence: parseInteger(parsePayload(record), 'recordSequence'),
      sequence: record.sequence,
      atMs: record.recordedAtMs,
    }));

  const ended = new Set(finished.map((forget) => forget.recordSequence));

  const resumed = new Set(
    [...started.values()]
      .filter((start) => start.payload['kind'] === 'record')
      .map((start) => start.payload['targetID']),
  );

  const open = records
    .filter((record) => record.kind === 'record.forget_started')
    .map((record) => parseInteger(parsePayload(record), 'recordSequence'))
    .filter((sequence) => !ended.has(sequence) && !resumed.has(String(sequence)));

  return { finished, open: [...new Set(open)] };
}
