import type { V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { V1_SOURCE_PREFIX } from './constants.ts';
import type { V1Binding, V1CodingRecord, V1CodingSource, V1SessionName } from './types.ts';

const tableRow = z.object({ name: z.string() });

// Reads v1's coding sessions with their tasks and records, and opens what the import needs of the
// sealed parts. A v1 from before coding sessions has none of the tables, and reads as empty.
export async function readV1CodingSource(source: V1Source): Promise<V1CodingSource> {
  const tables = new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((row) => tableRow.parse(row).name),
  );

  if (!tables.has('coding_sessions')) {
    return {
      bindings: [],
      names: [],
      startCursorCount: tables.has('coding_start_cursors') ? readStartCursorCount(source) : 0,
      cursors: new Map(),
      records: [],
    };
  }

  return {
    bindings: readBindings(source),
    names: readNames(source),
    startCursorCount: readStartCursorCount(source),
    cursors: readCursors(source),
    records: await readRecords(source),
  };
}

const countRow = z.object({ count: z.int() });

function readStartCursorCount(source: V1Source): number {
  return countRow.parse(source.get('SELECT count(*) AS count FROM coding_start_cursors')).count;
}

const bindingRow = z.object({
  task_id: z.string().min(1),
  adapter: z.string().min(1),
  session_id: z.string().min(1),
  origin: z.enum(['started', 'joined']),
  from_cursor: z.string(),
  unbound_at: z.int().nullable(),
  task_state: z.string(),
  read_cursor: z.int(),
  was_stopped: z.int(),
});

function readBindings(source: V1Source): readonly V1Binding[] {
  return source
    .all(
      `SELECT coding_sessions.task_id, adapter, session_id, origin, from_cursor, unbound_at,
          tasks.state AS task_state, tasks.read_cursor,
          EXISTS (SELECT 1 FROM actions WHERE actions.task_id = coding_sessions.task_id
            AND actions.tool = 'coding.stop' AND actions.status = 'done') AS was_stopped
        FROM coding_sessions LEFT JOIN tasks ON tasks.task_id = coding_sessions.task_id
        ORDER BY coding_sessions.task_id`,
    )
    .map((value) => {
      const row = bindingRow.parse(value);

      return {
        taskID: row.task_id,
        adapter: row.adapter,
        sessionID: row.session_id,
        origin: row.origin,
        fromCursor: row.from_cursor,
        unboundAtMs: row.unbound_at,
        taskState: row.task_state,
        readCursor: row.read_cursor,
        wasStopped: row.was_stopped === 1,
      };
    });
}

const nameRow = z.object({
  short_id: z.string().min(1),
  adapter: z.string(),
  session_id: z.string(),
});

function readNames(source: V1Source): readonly V1SessionName[] {
  return source
    .all('SELECT short_id, adapter, session_id FROM coding_session_ids ORDER BY named_sequence')
    .map((value) => {
      const row = nameRow.parse(value);

      return { shortID: row.short_id, adapter: row.adapter, sessionID: row.session_id };
    });
}

const cursorRow = z.object({ source_id: z.string(), cursor: z.string().nullable() });

// v1 keeps a source's place as JSON, which is null before its first read.
function readCursors(source: V1Source): ReadonlyMap<string, string> {
  const cursors = new Map<string, string>();

  for (const value of source.all('SELECT source_id, cursor FROM trigger_sources')) {
    const row = cursorRow.parse(value);

    if (row.source_id.startsWith(V1_SOURCE_PREFIX) && row.cursor !== null) {
      const cursor = z.object({ cursor: z.string().nullable() }).parse({
        cursor: parseJSON(row.cursor),
      }).cursor;

      if (cursor !== null) {
        cursors.set(row.source_id.slice(V1_SOURCE_PREFIX.length), cursor);
      }
    }
  }

  return cursors;
}

// Undefined for text that is no JSON.
function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return undefined;
  }
}

const recordRow = z.object({
  sequence: z.int(),
  recorded_at: z.int(),
  kind: z.string(),
  thread: z.string().nullable(),
  payload: z.string(),
  key_id: z.string().nullable(),
  sealed: z.instanceof(Uint8Array).nullable(),
});

// The kinds whose sealed part the import reads. The others only gain a reference to the session.
const OPENED_KINDS = new Set([
  'task.created',
  'task_message',
  'action.queued',
  'trigger.task_input',
  'task.run_report_requested',
  'tool_called',
]);

async function readRecords(source: V1Source): Promise<readonly V1CodingRecord[]> {
  const rows = source
    .all(
      `WITH calls AS (SELECT sequence, json_extract(payload, '$.callID') AS call_id FROM records
          WHERE kind = 'tool_called' AND json_extract(payload, '$.tool') LIKE 'coding.%')
        SELECT sequence, recorded_at, kind, thread, payload, key_id, sealed FROM records
        WHERE thread IN (SELECT task_id FROM coding_sessions)
          OR (kind = 'task_message'
            AND json_extract(payload, '$.from') IN (SELECT task_id FROM coding_sessions))
          OR sequence IN (SELECT sequence FROM calls)
          OR (kind = 'policy.action_proposed'
            AND json_extract(payload, '$.callSequence') IN (SELECT sequence FROM calls))
          OR (kind = 'tool_result'
            AND json_extract(payload, '$.callID') IN (SELECT call_id FROM calls))
        ORDER BY sequence`,
    )
    .map((row) => recordRow.parse(row));

  const records: V1CodingRecord[] = [];

  for (const row of rows) {
    records.push({
      sequence: row.sequence,
      atMs: row.recorded_at,
      kind: row.kind,
      thread: row.thread,
      payload: parseRecord(row.payload) ?? {},
      fields: OPENED_KINDS.has(row.kind) ? await readFields(source, row.key_id, row.sealed) : null,
      isSealed: row.sealed !== null,
    });
  }

  return records;
}

function parseRecord(text: string): V1CodingRecord['fields'] {
  const parsed = parseJSON(text);

  return isRecord(parsed) ? parsed : null;
}

// v1 seals a record's fields under the record's own key, bound to the key's ID.
async function readFields(
  source: V1Source,
  keyID: string | null,
  sealed: Uint8Array | null,
): Promise<V1CodingRecord['fields']> {
  if (keyID === null || sealed === null) {
    return null;
  }

  const opened = await source.openSealed(keyID, sealed, keyID);

  return opened.kind === 'open' ? parseRecord(new TextDecoder().decode(opened.bytes)) : null;
}
