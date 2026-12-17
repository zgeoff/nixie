import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { SKILL_EVENT_KINDS, SKILL_SUBJECT_TYPE } from '../constants.ts';

// Reads only the event, so a rebuild gives the same rows. Each event's subject is its skill, so
// erasing the skill erases every version and the row.
export const skillsProjection: Projection = {
  owner: 'skills',
  name: 'written',
  version: '1',
  kinds: SKILL_EVENT_KINDS,
  reset(sql) {
    sql.run('DELETE FROM skills_written');
  },
  apply(sql, event) {
    applySkillEvent(sql, event);
  },
  forget(sql, event) {
    forgetSkillEvent(sql, event);
  },
};

function applySkillEvent(sql: Sql, event: ProjectedEvent): void {
  const name = event.subject.id;

  if (event.kind === 'skills.written') {
    const version = event.data['version'];

    invariant(typeof version === 'string', () => `skills.written ${event.eventID} has no version`);

    sql.run(
      `INSERT INTO skills_written (name, written_event_id, version, state, written_at_ms)
        VALUES (?, ?, ?, 'active', ?)
        ON CONFLICT (name) DO UPDATE SET written_event_id = excluded.written_event_id,
          version = excluded.version, state = 'active', written_at_ms = excluded.written_at_ms`,
      name,
      event.eventID,
      version,
      event.atMs,
    );

    return;
  }

  const retired = event.data['retired'];

  invariant(typeof retired === 'boolean', () => `skills.retired ${event.eventID} has no retired`);

  const state = retired ? 'retired' : 'active';

  sql.run('UPDATE skills_written SET state = ? WHERE name = ?', state, name);
}

function forgetSkillEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type === SKILL_SUBJECT_TYPE && event.kind === 'skills.written') {
    sql.run(
      'DELETE FROM skills_written WHERE name = ? AND written_event_id = ?',
      event.subject.id,
      event.eventID,
    );
  }
}
