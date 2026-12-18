import type {
  Feature,
  FeatureKit,
  Policy,
  SubjectRef,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { buildCheckToken } from './operations/build-check-token.ts';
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

    // what the session may be, in the distribution's own words, such as a phone or a wall screen
    session_kind: string;
    enrolled_event_id: string;
    token_digest: string;
    created_at_ms: number;
    last_used_at_ms: number;
    revoked_at_ms: number | null;
  };
  devices_codes: {
    code_id: string;
    code_digest: string;
    session_kind: string;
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
  readonly 'devices.check': ReturnType<typeof buildCheckToken>;
  readonly 'devices.list': ReturnType<typeof buildListSessions>;
  readonly 'devices.revoke': ReturnType<typeof buildRevoke>;
  readonly 'devices.sign-out': ReturnType<typeof buildSignOut>;
};

export interface DevicesOptions {
  // The kinds of session a code can sign in, named by the distribution. A code that names none gives
  // the first.
  readonly sessionKinds: readonly [string, ...string[]];

  // Each runs in the transaction that ends a session, so what a feature keeps for the session ends
  // with it.
  readonly onSessionEnd: readonly WiredPort<[sessionID: string], void>[];
}

export interface Devices {
  // The distribution's policy, with every new action of an ended session refused first.
  readonly policy: (inner: Policy) => Policy;
  readonly feature: Feature<DeviceScope, DeviceOperations>;

  // The name of the device an action came from, or null when none made it or its name won't open.
  readonly readSessionLabel: WiredReadPort<[cause: readonly SubjectRef[]], string | null>;

  // Records a live session's use, at most once an hour, in the caller's transaction.
  readonly recordUse: WiredPort<[sessionID: string], void>;
}
