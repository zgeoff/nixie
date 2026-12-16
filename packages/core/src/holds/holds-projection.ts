import type { EventEnvelope, JsonObject, ProjectedEvent, Projection, Sql } from '../types.ts';
import { CORE_KINDS } from './core-kinds.ts';

// Erasing a held event removes its row, which withdraws a pending hold and drops the row of a
// settled one. A settlement is read from the envelope alone, so erasing its payload keeps the
// verdict, live and in a rebuild.
export const holdsProjection: Projection = {
  owner: 'core',
  name: 'holds',
  version: '1',
  kinds: Object.values(CORE_KINDS),
  reset: (sql) => {
    sql.run('DELETE FROM core_holds');
    sql.run('DELETE FROM core_settlements');
  },
  apply: (sql, event) => {
    if (event.kind === CORE_KINDS.held) {
      applyHeld(sql, event);
    }

    if (event.kind === CORE_KINDS.settled) {
      writeSettlement(sql, event);
    }
  },
  forget: (sql, envelope) => {
    if (envelope.kind === CORE_KINDS.held) {
      sql.run('DELETE FROM core_holds WHERE held_event_id = ?', envelope.eventID);
    }

    if (envelope.kind === CORE_KINDS.settled) {
      writeSettlement(sql, envelope);
    }
  },
};

// Only structure: the input and the reason stay in the sealed payload.
function applyHeld(sql: Sql, event: ProjectedEvent): void {
  const operation = readString(event.open, 'operation');
  const role = readString(event.open, 'actorRole');

  if (operation === null || role === null) {
    return;
  }

  sql.run(
    `INSERT INTO core_holds (hold_id, held_event_id, actor_id, actor_role, operation, at_ms)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (hold_id) DO NOTHING`,
    event.subject.id,
    event.eventID,
    event.actorID,
    role,
    operation,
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

// The first settlement of a hold wins, so a replay writes the same row the live append did.
function writeSettlement(sql: Sql, envelope: EventEnvelope): void {
  const operation = readString(envelope.open, 'operation');
  const verdict = readString(envelope.open, 'verdict');
  const outcome = readString(envelope.open, 'outcome');

  if (operation === null || (verdict !== 'approve' && verdict !== 'reject') || outcome === null) {
    return;
  }

  sql.run(
    `INSERT INTO core_settlements (hold_id, operation, verdict, outcome, settled_by, settled_at_ms)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (hold_id) DO NOTHING`,
    envelope.subject.id,
    operation,
    verdict,
    outcome,
    envelope.actorID,
    envelope.atMs,
  );
}
