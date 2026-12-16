import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { ITEM_SUBJECT_TYPE, MEMORY_EVENT_KINDS } from '../constants.ts';
import type { ItemContent, MemoryEvent } from '../types.ts';
import { parseMemoryEvent } from './parse-memory-event.ts';
import { pickChangeRow } from './pick-change-row.ts';

// Reads only the event and the memory tables, never the clock, so a rebuild gives the same rows.
// The tables keep structure and changes only; text, labels and quotes stay sealed in the events,
// and each item keeps the ID of the event that holds its current content.
export const memoryProjection: Projection = {
  owner: 'memory',
  name: 'items',
  version: '2',
  kinds: MEMORY_EVENT_KINDS,

  reset(sql) {
    sql.run('DELETE FROM memory_items');
    sql.run('DELETE FROM memory_versions');
    sql.run('DELETE FROM memory_sources');
    sql.run('DELETE FROM memory_changes');
  },

  apply(sql, event) {
    applyMemoryEvent(sql, event);
  },

  forget(sql, event) {
    forgetMemoryEvent(sql, event);
  },
};

function applyMemoryEvent(sql: Sql, event: ProjectedEvent): void {
  const parsed = parseMemoryEvent(event.kind, event.data);

  invariant(parsed.kind === 'valid', () => `memory projection got a bad event ${event.eventID}`);

  const itemID = event.subject.id;

  match(parsed.input)
    .with({ kind: 'memory.remembered' }, (matched) => {
      const payload = matched.payload;
      const version = payload.version ?? 1;

      invariant(payload.itemID === itemID, 'memory.remembered subject must be its item');

      sql.run(
        `INSERT INTO memory_items
          (item_id, short_id, state, version, content_event_id, subject, provenance, is_pinned,
            until_ms, created_at_ms, edited_at_ms)
          VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)`,
        itemID,
        readOpenText(event, 'shortID'),
        version,
        event.eventID,
        payload.subject,
        readOpenText(event, 'provenance'),
        toFlag(payload.isPinned),
        payload.untilMs,
        event.atMs,
        event.atMs,
      );

      writeVersion(sql, event, version, payload);
    })
    .with({ kind: 'memory.edited' }, (matched) => {
      const payload = matched.payload;

      sql.run(
        `UPDATE memory_items SET version = ?, content_event_id = ?, subject = ?, provenance = ?,
            until_ms = ?, edited_at_ms = ?
          WHERE item_id = ? AND state IN ('active', 'retired')`,
        payload.version,
        event.eventID,
        payload.subject,
        readOpenText(event, 'provenance'),
        payload.untilMs,
        event.atMs,
        itemID,
      );

      writeVersion(sql, event, payload.version, payload);
    })
    .with({ kind: 'memory.retired' }, () => {
      sql.run(
        "UPDATE memory_items SET state = 'retired', retired_at_ms = ? WHERE item_id = ? AND state = 'active'",
        event.atMs,
        itemID,
      );
    })
    .with({ kind: 'memory.restored' }, () => {
      sql.run(
        "UPDATE memory_items SET state = 'active', retired_at_ms = NULL WHERE item_id = ? AND state = 'retired'",
        itemID,
      );
    })
    .with({ kind: 'memory.pinned' }, (matched) => {
      const payload = matched.payload;

      sql.run(
        "UPDATE memory_items SET is_pinned = ? WHERE item_id = ? AND state != 'forgotten'",
        toFlag(payload.isPinned),
        itemID,
      );
    })
    .with({ kind: 'memory.quoted' }, () => {})
    .exhaustive();

  writeChange(sql, event, parsed.input);
}

function readOpenText(event: EventEnvelope, field: string): string {
  const value = event.open?.[field];

  invariant(typeof value === 'string', `memory event ${event.eventID} lacks its ${field}`);

  return value;
}

function toFlag(value: boolean): number {
  return value ? 1 : 0;
}

function writeVersion(
  sql: Sql,
  event: ProjectedEvent,
  version: number,
  content: ItemContent,
): void {
  sql.run(
    `INSERT INTO memory_versions (item_id, version, event_id, at_ms, actor_id)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM memory_items WHERE item_id = ?)`,
    event.subject.id,
    version,
    event.eventID,
    event.atMs,
    event.actorID,
    event.subject.id,
  );

  for (const eventID of content.eventIDs) {
    sql.run(
      'INSERT OR IGNORE INTO memory_sources (item_id, version, event_id) VALUES (?, ?, ?)',
      event.subject.id,
      version,
      eventID,
    );
  }
}

function writeChange(sql: Sql, event: ProjectedEvent, parsed: MemoryEvent): void {
  const current = sql.get('SELECT version FROM memory_items WHERE item_id = ?', event.subject.id);
  const currentVersion = current === undefined ? null : Number(current['version']);
  const row = pickChangeRow(event, parsed, currentVersion);

  if (row === null) {
    return;
  }

  sql.run(
    `INSERT INTO memory_changes
      (event_id, item_id, seq, change, version, at_ms, actor_id, provenance, is_notice,
        undoes_event_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.eventID,
    row.itemID,
    row.seq,
    row.change,
    row.version,
    row.atMs,
    row.actorID,
    row.provenance,
    toFlag(row.isNotice),
    row.undoesEventID,
  );
}

// Only forgetting a whole item erases its events. Erasing a content event leaves a forgotten stub
// built from the envelope alone, so a rebuild and the live path agree; a quote holds no row.
function forgetMemoryEvent(sql: Sql, event: EventEnvelope): void {
  sql.run('DELETE FROM memory_changes WHERE event_id = ?', event.eventID);

  if (
    event.subject.type !== ITEM_SUBJECT_TYPE ||
    (event.kind !== 'memory.remembered' && event.kind !== 'memory.edited')
  ) {
    return;
  }

  const version = event.open?.['version'];
  const forgottenAtMs = event.payload.kind === 'erased' ? event.payload.erasedAtMs : null;

  invariant(typeof version === 'number', `memory event ${event.eventID} lacks its version`);

  sql.run(
    `INSERT INTO memory_items
      (item_id, short_id, state, version, is_pinned, created_at_ms, edited_at_ms, forgotten_at_ms)
      VALUES (?, ?, 'forgotten', ?, 0, ?, ?, ?)
      ON CONFLICT (item_id) DO UPDATE SET
        state = 'forgotten', content_event_id = NULL, subject = NULL, provenance = NULL,
        is_pinned = 0, until_ms = NULL, retired_at_ms = NULL,
        forgotten_at_ms = excluded.forgotten_at_ms,
        version = MAX(version, excluded.version),
        created_at_ms = MIN(created_at_ms, excluded.created_at_ms),
        edited_at_ms = MAX(edited_at_ms, excluded.edited_at_ms)`,
    event.subject.id,
    readOpenText(event, 'shortID'),
    version,
    event.atMs,
    event.atMs,
    forgottenAtMs,
  );

  sql.run(
    `INSERT INTO memory_versions (item_id, version, event_id, at_ms, actor_id)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (item_id, version) DO NOTHING`,
    event.subject.id,
    version,
    event.eventID,
    event.atMs,
    event.actorID,
  );

  sql.run('DELETE FROM memory_sources WHERE item_id = ?', event.subject.id);
}
