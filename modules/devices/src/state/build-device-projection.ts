import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import {
  CODE_SUBJECT_TYPE,
  DEVICE_EVENT_KINDS,
  PASSKEY_SUBJECT_TYPE,
  SESSION_SUBJECT_TYPE,
} from '../constants.ts';
import type { ActionProcedure, DeviceKit, DeviceTables } from '../types.ts';
import { parseDeviceEvent } from './parse-device-event.ts';

// Reads only the event and the devices tables, never the clock, so a rebuild gives the same rows.
export function buildDeviceProjection(kit: DeviceKit): Projection<DeviceTables> {
  return kit.projection({
    name: 'sessions',
    version: 6,
    kinds: DEVICE_EVENT_KINDS,
    reset: async (db) => {
      await db.deleteFrom('devices_sessions').execute();
      await db.deleteFrom('devices_codes').execute();
      await db.deleteFrom('devices_actions').execute();
      await db.deleteFrom('devices_refusals').execute();
      await db.deleteFrom('devices_passkeys').execute();
    },
    apply: (db, event) => applyDeviceEvent(db, event),
    forget: (db, event) => forgetDeviceEvent(db, event),
  });
}

type Db = Transaction<DeviceTables>;

type ProjectedEvent = Parameters<Projection<DeviceTables>['apply']>[1];

async function applyDeviceEvent(db: Db, event: ProjectedEvent): Promise<void> {
  const subjectID = event.subject.id;

  await match(parseDeviceEvent(event.kind, event.data))
    .with({ kind: 'devices.code-issued' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .insertInto('devices_codes')
        .values({
          code_id: subjectID,
          code_digest: payload.codeDigest,
          issued_by: payload.issuedBy,
          expires_at_ms: payload.expiresAtMs,
          used_by: null,
          session_kind: payload.sessionKind,
          issued_on: payload.issuedOn,
          ended_at_ms: null,
          passkey_id: null,
        })
        .execute();

      if (payload.actionDigest !== null) {
        await writeAction(db, {
          actionDigest: payload.actionDigest,
          procedure: 'issue-code',
          inputKey: payload.issuedBy ?? '',
          subjectID,
        });
      }
    })
    .with({ kind: 'devices.code-replaced' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .updateTable('devices_codes')
        .set({ code_digest: payload.codeDigest })
        .where('code_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.code-ended' }, async () => {
      await db
        .updateTable('devices_codes')
        .set({ ended_at_ms: event.atMs })
        .where('code_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.enrolled' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .insertInto('devices_sessions')
        .values({
          session_id: subjectID,
          code_id: payload.codeID,
          enrolled_event_id: event.eventID,
          token_digest: payload.tokenDigest,
          created_at_ms: event.atMs,
          last_used_at_ms: event.atMs,
          revoked_at_ms: null,
          session_kind: payload.sessionKind,
          issued_on: payload.issuedOn,
          renamed_event_id: null,
          lock_number: 0,
          locked_at_ms: null,
          auto_lock_minutes: null,
          last_input_at_ms: event.atMs,
        })
        .execute();

      await db
        .updateTable('devices_codes')
        .set({ used_by: subjectID })
        .where('code_id', '=', payload.codeID)
        .execute();

      await writeAction(db, {
        actionDigest: payload.actionDigest,
        procedure: 'enrol',
        inputKey: payload.inputDigest,
        subjectID,
      });
    })
    .with({ kind: 'devices.token-replaced' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .updateTable('devices_sessions')
        .set({ token_digest: payload.tokenDigest })
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.renamed' }, async () => {
      await db
        .updateTable('devices_sessions')
        .set({ renamed_event_id: event.eventID })
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.token-refused' }, async () => {
      await db
        .insertInto('devices_refusals')
        .values({ subject_id: subjectID, refused_at_ms: event.atMs })
        .onConflict((conflict) =>
          conflict.column('subject_id').doUpdateSet({ refused_at_ms: event.atMs }),
        )
        .execute();
    })
    .with({ kind: 'devices.used' }, async () => {
      await db
        .updateTable('devices_sessions')
        .set({ last_used_at_ms: event.atMs })
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.revoked' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .updateTable('devices_sessions')
        .set({ revoked_at_ms: event.atMs })
        .where('session_id', '=', subjectID)
        .where('revoked_at_ms', 'is', null)
        .execute();

      if (payload.actionDigest !== null) {
        await writeAction(db, {
          actionDigest: payload.actionDigest,
          procedure: 'revoke',
          inputKey: subjectID,
          subjectID,
        });
      }
    })
    .with({ kind: 'devices.locked' }, async () => {
      await db
        .updateTable('devices_sessions')
        .set((row) => ({ lock_number: row('lock_number', '+', 1), locked_at_ms: event.atMs }))
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.unlocked' }, async () => {
      await db
        .updateTable('devices_sessions')
        .set((row) => ({
          lock_number: row('lock_number', '+', 1),
          locked_at_ms: null,
          last_input_at_ms: event.atMs,
        }))
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.auto-lock-set' }, async (deviceEvent) => {
      await db
        .updateTable('devices_sessions')
        .set((row) => ({
          lock_number: row('lock_number', '+', 1),
          auto_lock_minutes: deviceEvent.payload.afterMinutes,
          last_input_at_ms: event.atMs,
        }))
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.input-seen' }, async (deviceEvent) => {
      await db
        .updateTable('devices_sessions')
        .set({ last_input_at_ms: deviceEvent.payload.atMs })
        .where('session_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.passkey-added' }, async (deviceEvent) => {
      const payload = deviceEvent.payload;

      await db
        .insertInto('devices_passkeys')
        .values({
          passkey_id: subjectID,
          credential_id: payload.credentialID,
          public_key: payload.publicKey,
          counter: payload.counter,
          origin: payload.origin,
          is_synced: payload.isSynced ? 1 : 0,
          allowed_by: payload.allowedBy.kind,
          action_digest: payload.actionDigest,
          added_event_id: event.eventID,
          added_at_ms: event.atMs,
          last_used_at_ms: null,
          ended_at_ms: null,
          ended_by: null,
        })
        .execute();

      if (payload.allowedBy.kind === 'host-code') {
        await db
          .updateTable('devices_codes')
          .set({ passkey_id: subjectID })
          .where('code_id', '=', payload.allowedBy.codeID)
          .execute();
      }
    })
    .with({ kind: 'devices.passkey-used' }, async (deviceEvent) => {
      await db
        .updateTable('devices_passkeys')
        .set({ counter: deviceEvent.payload.counter, last_used_at_ms: event.atMs })
        .where('passkey_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'devices.passkey-ended' }, async (deviceEvent) => {
      await db
        .updateTable('devices_passkeys')
        .set({ ended_at_ms: event.atMs, ended_by: deviceEvent.payload.by })
        .where('passkey_id', '=', subjectID)
        .where('ended_at_ms', 'is', null)
        .execute();
    })
    .exhaustive();
}

interface ActionDraft {
  readonly actionDigest: string;
  readonly procedure: ActionProcedure;
  readonly inputKey: string;
  readonly subjectID: string;
}

async function writeAction(db: Db, action: ActionDraft): Promise<void> {
  await db
    .insertInto('devices_actions')
    .values({
      action_digest: action.actionDigest,
      procedure: action.procedure,
      input_key: action.inputKey,
      subject_id: action.subjectID,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

// Erasing any event of a session, a code or a passkey removes it, so an erased history never brings a
// revoked session back, and the live rows match a rebuild.
async function forgetDeviceEvent(db: Db, event: EventEnvelope): Promise<void> {
  const subjectID = event.subject.id;

  if (event.subject.type === SESSION_SUBJECT_TYPE) {
    await db.deleteFrom('devices_sessions').where('session_id', '=', subjectID).execute();
  }

  if (event.subject.type === CODE_SUBJECT_TYPE) {
    await db.deleteFrom('devices_codes').where('code_id', '=', subjectID).execute();
  }

  if (event.subject.type === PASSKEY_SUBJECT_TYPE) {
    await db.deleteFrom('devices_passkeys').where('passkey_id', '=', subjectID).execute();
  }

  await db.deleteFrom('devices_refusals').where('subject_id', '=', subjectID).execute();
  await db.deleteFrom('devices_actions').where('subject_id', '=', subjectID).execute();
}
