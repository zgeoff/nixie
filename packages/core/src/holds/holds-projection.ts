import type { EventEnvelope, JsonObject, ProjectedEvent, Projection, Sql } from '../types.ts';
import { CORE_KINDS } from './core-kinds.ts';

// Keeps core_holds from the log. Erasing a held event withdraws its hold, the same as a rebuild,
// which never sees an erased payload.
export const holdsProjection: Projection = {
  owner: 'core',
  name: 'holds',
  version: '1',
  kinds: Object.values(CORE_KINDS),
  reset: (sql) => {
    sql.run('DELETE FROM core_holds');
  },
  apply: (sql, event) => {
    if (event.kind === CORE_KINDS.held) {
      applyHeld(sql, event);
    }

    if (event.kind === CORE_KINDS.settled) {
      applySettled(sql, event);
    }
  },
  forget: (sql, envelope: EventEnvelope) => {
    if (envelope.kind === CORE_KINDS.held) {
      sql.run('DELETE FROM core_holds WHERE held_event_id = ?', envelope.eventID);
    }
  },
};

function applyHeld(sql: Sql, event: ProjectedEvent): void {
  const operation = readString(event.open, 'operation');
  const role = readString(event.open, 'actorRole');
  const reason = readString(event.data, 'reason');

  if (operation === null || role === null || reason === null) {
    return;
  }

  sql.run(
    `INSERT INTO core_holds (hold_id, held_event_id, actor_id, actor_role, operation, reason, at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (hold_id) DO NOTHING`,
    event.subject.id,
    event.eventID,
    event.actorID,
    role,
    operation,
    reason,
    event.atMs,
  );
}

function readString(value: JsonObject | null, key: string): string | null {
  if (value === null) {
    return null;
  }

  const field = Object.hasOwn(value, key) ? value[key] : undefined;

  return typeof field === 'string' ? field : null;
}

function applySettled(sql: Sql, event: ProjectedEvent): void {
  const verdict = readString(event.open, 'verdict');
  const outcome = readString(event.open, 'outcome');

  if ((verdict !== 'approve' && verdict !== 'reject') || outcome === null) {
    return;
  }

  sql.run(
    `UPDATE core_holds SET verdict = ?, outcome = ?, settled_by = ?, settled_at_ms = ?
     WHERE hold_id = ? AND verdict IS NULL`,
    verdict,
    outcome,
    event.actorID,
    event.atMs,
    event.subject.id,
  );
}
