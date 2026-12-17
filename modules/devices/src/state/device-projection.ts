import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { CODE_SUBJECT_TYPE, DEVICE_EVENT_KINDS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import type { ActionProcedure } from '../types.ts';
import { parseDeviceEvent } from './parse-device-event.ts';

// Reads only the event and the devices tables, never the clock, so a rebuild gives the same rows.
export const deviceProjection: Projection = {
  owner: 'devices',
  name: 'sessions',
  version: '1',
  kinds: DEVICE_EVENT_KINDS,
  reset(sql) {
    sql.run('DELETE FROM devices_sessions');
    sql.run('DELETE FROM devices_codes');
    sql.run('DELETE FROM devices_actions');
  },
  apply(sql, event) {
    applyDeviceEvent(sql, event);
  },
  forget(sql, event) {
    forgetDeviceEvent(sql, event);
  },
};

function applyDeviceEvent(sql: Sql, event: ProjectedEvent): void {
  const parsed = parseDeviceEvent(event.kind, event.data);

  invariant(parsed.kind === 'valid', () => `devices projection got a bad event ${event.eventID}`);

  const subjectID = event.subject.id;

  match(parsed.input)
    .with({ kind: 'devices.code-issued' }, (deviceEvent) => {
      const payload = deviceEvent.payload;

      sql.run(
        `INSERT INTO devices_codes (code_id, code_digest, issued_by, expires_at_ms, used_by)
          VALUES (?, ?, ?, ?, NULL)`,
        subjectID,
        payload.codeDigest,
        payload.issuedBy,
        payload.expiresAtMs,
      );

      if (payload.actionDigest !== null) {
        writeAction(sql, {
          actionDigest: payload.actionDigest,
          procedure: 'issue-code',
          inputKey: payload.issuedBy ?? '',
          subjectID,
        });
      }
    })
    .with({ kind: 'devices.code-replaced' }, (deviceEvent) => {
      const payload = deviceEvent.payload;

      sql.run(
        'UPDATE devices_codes SET code_digest = ? WHERE code_id = ?',
        payload.codeDigest,
        subjectID,
      );
    })
    .with({ kind: 'devices.enrolled' }, (deviceEvent) => {
      const payload = deviceEvent.payload;

      sql.run(
        `INSERT INTO devices_sessions
          (session_id, code_id, enrolled_event_id, token_digest, created_at_ms, last_used_at_ms, revoked_at_ms)
          VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        subjectID,
        payload.codeID,
        event.eventID,
        payload.tokenDigest,
        event.atMs,
        event.atMs,
      );

      sql.run('UPDATE devices_codes SET used_by = ? WHERE code_id = ?', subjectID, payload.codeID);

      writeAction(sql, {
        actionDigest: payload.actionDigest,
        procedure: 'enrol',
        inputKey: payload.inputDigest,
        subjectID,
      });
    })
    .with({ kind: 'devices.token-replaced' }, (deviceEvent) => {
      const payload = deviceEvent.payload;

      sql.run(
        'UPDATE devices_sessions SET token_digest = ? WHERE session_id = ?',
        payload.tokenDigest,
        subjectID,
      );
    })
    .with({ kind: 'devices.used' }, () => {
      sql.run(
        'UPDATE devices_sessions SET last_used_at_ms = ? WHERE session_id = ?',
        event.atMs,
        subjectID,
      );
    })
    .with({ kind: 'devices.revoked' }, (deviceEvent) => {
      const payload = deviceEvent.payload;

      sql.run(
        'UPDATE devices_sessions SET revoked_at_ms = ? WHERE session_id = ? AND revoked_at_ms IS NULL',
        event.atMs,
        subjectID,
      );

      if (payload.actionDigest !== null) {
        writeAction(sql, {
          actionDigest: payload.actionDigest,
          procedure: 'revoke',
          inputKey: subjectID,
          subjectID,
        });
      }
    })
    .exhaustive();
}

interface ActionDraft {
  readonly actionDigest: string;
  readonly procedure: ActionProcedure;
  readonly inputKey: string;
  readonly subjectID: string;
}

function writeAction(sql: Sql, action: ActionDraft): void {
  sql.run(
    `INSERT OR IGNORE INTO devices_actions (action_digest, procedure, input_key, subject_id)
      VALUES (?, ?, ?, ?)`,
    action.actionDigest,
    action.procedure,
    action.inputKey,
    action.subjectID,
  );
}

// Erasing any event of a session or a code removes it, so an erased history never brings a
// revoked session back, and the live rows match a rebuild.
function forgetDeviceEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type === SESSION_SUBJECT_TYPE) {
    sql.run('DELETE FROM devices_sessions WHERE session_id = ?', event.subject.id);
    sql.run('DELETE FROM devices_actions WHERE subject_id = ?', event.subject.id);
  }

  if (event.subject.type === CODE_SUBJECT_TYPE) {
    sql.run('DELETE FROM devices_codes WHERE code_id = ?', event.subject.id);
    sql.run('DELETE FROM devices_actions WHERE subject_id = ?', event.subject.id);
  }
}
