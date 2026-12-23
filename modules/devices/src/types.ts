import type {
  Actor,
  Feature,
  FeatureKit,
  Policy,
  Service,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { DEVICES_SERVICE } from './constants.ts';
import type { buildEnrol } from './operations/build-enrol.ts';
import type { buildIssueCode } from './operations/build-issue-code.ts';
import type { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import type { buildListSessions } from './operations/build-list-sessions.ts';
import type { buildRename } from './operations/build-rename.ts';
import type { buildRevoke } from './operations/build-revoke.ts';
import type { buildSignOutAll } from './operations/build-sign-out-all.ts';
import type { buildSignOut } from './operations/build-sign-out.ts';

// Each secret is stored only as this feature's keyed fingerprint, never in the clear, and the device
// name stays sealed in the event that gave it, so the tables hold no words.
export interface DeviceTables {
  devices_sessions: {
    session_id: string;
    code_id: string;
    enrolled_event_id: string;
    token_digest: string;
    created_at_ms: number;
    last_used_at_ms: number;
    revoked_at_ms: number | null;

    // Null for one from before nixie had kinds of session, which is of the first kind.
    session_kind: string | null;

    // The session whose code signed this one in, or null for a code from the host.
    issued_on: string | null;

    // The newest rename, or null while the device keeps the name it signed in with.
    renamed_event_id: string | null;
  };
  devices_codes: {
    code_id: string;
    code_digest: string;
    issued_by: string | null;
    expires_at_ms: number;
    used_by: string | null;
    session_kind: string | null;
    issued_on: string | null;
    ended_at_ms: number | null;
  };

  // A client action's ID, as a keyed fingerprint, and what its first call did, so a retry answers
  // the same session or code.
  devices_actions: {
    action_digest: string;
    procedure: ActionProcedure;
    input_key: string;
    subject_id: string;
  };

  // When the token of a session, or one nixie never issued, was last recorded as refused.
  devices_refusals: { subject_id: string; refused_at_ms: number };
}

export type ActionProcedure = 'issue-code' | 'enrol' | 'revoke';

export interface DeviceScope {
  readonly name: 'devices';
  readonly tables: DeviceTables;
  readonly subjects: 'devices.session' | 'devices.code' | 'devices.unknown-token';
}

export type DeviceKit = FeatureKit<DeviceScope>;

export type SessionRow = DeviceTables['devices_sessions'];

export type CodeRow = DeviceTables['devices_codes'];

export type ActionRow = DeviceTables['devices_actions'];

export interface SessionKind {
  readonly name: string;

  // The one actor of the kind. The session in an action's cause says which device acted.
  readonly actor: Actor;

  // Whether a page of the session gets the live feed. The first kind alone.
  readonly hasFeed?: true;

  // Whether an open connection counts as use, as for a screen that nobody touches.
  readonly staysWhileOpen?: true;
}

// How a session ended: signed out here or from another device, unused for too long, or ended with
// every other one because its store was restored.
export type SessionEnd = 'signed-out' | 'lapsed' | 'restored';

export interface FixedToken {
  readonly sessionKind: string;

  // SHA-256 of the token, in hex.
  readonly digest: string;
}

export interface DevicesOptions {
  // The first is the kind that a code gives when nobody names one.
  readonly sessionKinds: readonly [SessionKind, ...SessionKind[]];

  // Tokens that the settings hold. Each reaches what its kind reaches, and has no session.
  readonly fixedTokens?: readonly FixedToken[];

  // Each runs in the write that ends a session.
  readonly onSessionEnd?: readonly WiredPort<[sessionID: string, how: SessionEnd], void>[];
}

export type CheckedSession =
  | {
      readonly kind: 'live';

      // Null for a fixed token.
      readonly sessionID: string | null;
      readonly sessionKind: string;
    }

  // The ended session, or null for a token nixie never issued.
  | { readonly kind: 'refused'; readonly sessionID: string | null }

  // Before the start and after the stop, so the client keeps its session.
  | { readonly kind: 'stopped' }

  // The session could not be read, or its use not recorded.
  | {
      readonly kind: 'failed';
      readonly step: 'read-session' | 'record-use';
      readonly error: unknown;
    };

interface CheckOptions {
  // open is for a feed or a connection that stays open, which counts as use only for a kind that
  // stays while it is open.
  readonly for: 'call' | 'open';
}

interface WaitRequest {
  readonly sessionID: string;
  readonly until: 'ended';

  // Rejects the wait with its reason.
  readonly signal: AbortSignal;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type DeviceOperations = {
  readonly 'devices.issue-code': ReturnType<typeof buildIssueCode>;
  readonly 'devices.issue-operator-code': ReturnType<typeof buildIssueOperatorCode>;
  readonly 'devices.enrol': ReturnType<typeof buildEnrol>;
  readonly 'devices.list': ReturnType<typeof buildListSessions>;
  readonly 'devices.rename': ReturnType<typeof buildRename>;
  readonly 'devices.revoke': ReturnType<typeof buildRevoke>;
  readonly 'devices.sign-out': ReturnType<typeof buildSignOut>;
  readonly 'devices.sign-out-all': ReturnType<typeof buildSignOutAll>;
};

export interface DevicesService extends Service<
  typeof DEVICES_SERVICE,
  Feature<DeviceScope, DeviceOperations>
> {
  readonly owner: Feature<DeviceScope, DeviceOperations>;

  // Each opens a transaction of its own, so never call one inside another.
  readonly sessions: {
    // Whose token it is. It records no action, only the session's use, at most once an hour.
    readonly check: (token: string, options: CheckOptions) => Promise<CheckedSession>;

    // Whether a sign-in with the code can succeed, or be a repeat of one that did. A caller asks
    // before it signs in, because a sign-in is recorded, and a stranger's guesses would fill the log.
    readonly checkCode: (code: string) => Promise<'closed' | 'open' | 'stopped'>;

    // The name of the device that the session signed in on, or null for a session nixie doesn't
    // know or whose name can't be read.
    readonly readDeviceName: (sessionID: string) => Promise<string | null>;
  };

  // Notes that an ended session's token came again, or, with null, one nixie never issued.
  readonly recordRefusedToken: (sessionID: string | null) => Promise<void>;

  // Resolves once the session has ended, at once when it already has. A stop of nixie rejects it.
  readonly waitForClose: (request: WaitRequest) => Promise<'ended'>;

  // As the distribution declared them, the first kind first.
  readonly sessionKinds: DevicesOptions['sessionKinds'];

  // The distribution's policy, which then judges no action of a session that has ended.
  readonly guard: (policy: Policy) => Policy;

  // These run in the caller's transaction.
  readonly isSessionLive: WiredReadPort<[sessionID: string], boolean>;
  readonly readDeviceName: WiredReadPort<[sessionID: string], string | null>;
}
