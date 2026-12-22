import type { Feature, FeatureKit, WiredPort, WiredReadPort } from '@heynixie/kernel';
import type { buildEnrol } from './operations/build-enrol.ts';
import type { buildIssueCode } from './operations/build-issue-code.ts';
import type { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import type { buildListSessions } from './operations/build-list-sessions.ts';
import type { buildRevoke } from './operations/build-revoke.ts';
import type { buildSignOut } from './operations/build-sign-out.ts';

// Each secret is stored only as this feature's keyed fingerprint, never in the clear, and the device
// name stays sealed in its enrolment event, so the tables hold no words.
export interface DeviceTables {
  devices_sessions: {
    session_id: string;
    code_id: string;
    enrolled_event_id: string;
    token_digest: string;
    created_at_ms: number;
    last_used_at_ms: number;
    revoked_at_ms: number | null;
  };
  devices_codes: {
    code_id: string;
    code_digest: string;
    issued_by: string | null;
    expires_at_ms: number;
    used_by: string | null;
  };

  // A client action's ID, as a keyed fingerprint, and what its first call did, so a retry answers
  // the same session or code.
  devices_actions: {
    action_digest: string;
    procedure: ActionProcedure;
    input_key: string;
    subject_id: string;
  };
}

export type ActionProcedure = 'issue-code' | 'enrol' | 'revoke';

export interface DeviceScope {
  readonly name: 'devices';
  readonly tables: DeviceTables;
  readonly subjects: 'devices.session' | 'devices.code';
}

export type DeviceKit = FeatureKit<DeviceScope>;

export type SessionRow = DeviceTables['devices_sessions'];

export type CodeRow = DeviceTables['devices_codes'];

export type ActionRow = DeviceTables['devices_actions'];

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type DeviceOperations = {
  readonly 'devices.issue-code': ReturnType<typeof buildIssueCode>;
  readonly 'devices.issue-operator-code': ReturnType<typeof buildIssueOperatorCode>;
  readonly 'devices.enrol': ReturnType<typeof buildEnrol>;
  readonly 'devices.list': ReturnType<typeof buildListSessions>;
  readonly 'devices.revoke': ReturnType<typeof buildRevoke>;
  readonly 'devices.sign-out': ReturnType<typeof buildSignOut>;
};

export type TokenSession =
  | { readonly kind: 'live'; readonly sessionID: string; readonly isUseDue: boolean }
  | { readonly kind: 'refused' };

export interface Devices {
  readonly feature: Feature<DeviceScope, DeviceOperations>;

  // The live session a token belongs to, read outside any action.
  readonly readTokenSession: WiredReadPort<[token: string], TokenSession>;

  // Records a live session's use, at most once an hour, in the caller's transaction.
  readonly recordUse: WiredPort<[sessionID: string], void>;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: WiredReadPort<[sessionID: string], string | null>;
}
