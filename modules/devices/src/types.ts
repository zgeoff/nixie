import type {
  Actor,
  Feature,
  FeatureKit,
  Policy,
  Presence,
  Service,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { DEVICES_SERVICE } from './constants.ts';
import type { buildEnrol } from './operations/build-enrol.ts';
import type { buildIssueCode } from './operations/build-issue-code.ts';
import type { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import type { buildListPasskeys } from './operations/build-list-passkeys.ts';
import type { buildListSessions } from './operations/build-list-sessions.ts';
import type { buildRename } from './operations/build-rename.ts';
import type { buildRevokePasskey } from './operations/build-revoke-passkey.ts';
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

    // The passkey that a host code added, or null while it added none.
    passkey_id: string | null;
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

  // Every passkey ever added. Its label stays sealed in the event that added it.
  devices_passkeys: {
    passkey_id: string;
    credential_id: string;

    // COSE, in base64url
    public_key: string;

    // The authenticator's own count of its uses, or zero for one that keeps none.
    counter: number;
    origin: string;
    is_synced: number;
    allowed_by: 'host-code' | 'passkey';
    action_digest: string;
    added_event_id: string;
    added_at_ms: number;
    last_used_at_ms: number | null;
    ended_at_ms: number | null;

    // The actor that revoked it, or the passkey that replaced it.
    ended_by: string | null;
  };
}

export type ActionProcedure = 'issue-code' | 'enrol' | 'revoke';

export interface DeviceScope {
  readonly name: 'devices';
  readonly tables: DeviceTables;
  readonly subjects:
    | 'devices.session'
    | 'devices.code'
    | 'devices.passkey'
    | 'devices.unknown-token';
}

export type DeviceKit = FeatureKit<DeviceScope>;

export type SessionRow = DeviceTables['devices_sessions'];

export type CodeRow = DeviceTables['devices_codes'];

export type PasskeyRow = DeviceTables['devices_passkeys'];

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

  // Where browsers reach nixie, such as https://nixie.example, or null for a nixie that serves none. A
  // passkey belongs to this address, and one with no host name takes none.
  readonly origin: string | null;

  // The transport that each tap's presence names, which is the one the web server's capability takes.
  readonly transport: string;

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
  readonly 'devices.list-passkeys': ReturnType<typeof buildListPasskeys>;
  readonly 'devices.revoke-passkey': ReturnType<typeof buildRevokePasskey>;
};

// recent takes a tap or the window that one opened, and fresh a tap alone.
export type TapLevel = 'recent' | 'fresh';

// What one tap is for. A tap asked for one purpose serves no other.
export type TapPurpose =
  | { readonly kind: 'act'; readonly operation: string; readonly inputDigest: string }
  | { readonly kind: 'add-passkey' };

export type TapRefusal =
  | 'malformed'
  | 'unknown-challenge'
  | 'lapsed'
  | 'other-purpose'
  | 'no-proof';

interface Credential {
  readonly id: string;
  readonly type: 'public-key';
}

// What a browser asks a passkey to sign, in WebAuthn's own names.
export interface TapOptions {
  readonly challenge: string;
  readonly rpId: string;
  readonly timeout: number;
  readonly allowCredentials: Credential[];
  readonly userVerification: 'required';
}

// What a browser makes a new passkey from, in WebAuthn's own names.
export interface PasskeyOptions {
  readonly challenge: string;
  readonly rp: { readonly id: string; readonly name: string };
  readonly user: { readonly id: string; readonly name: string; readonly displayName: string };
  readonly pubKeyCredParams: { readonly alg: number; readonly type: 'public-key' }[];
  readonly timeout: number;
  readonly excludeCredentials: Credential[];
  readonly authenticatorSelection: {
    readonly residentKey: 'required';
    readonly requireResidentKey: true;
    readonly userVerification: 'required';
  };
  readonly attestation: 'none';
}

type AskedTap =
  | { readonly kind: 'asked'; readonly options: TapOptions }
  | { readonly kind: 'no-passkey' };

type VerifiedTap =
  | {
      readonly kind: 'tapped';
      readonly passkeyID: string;
      readonly presence: Presence;

      // Call it once the act has ended, with whether the act newly did what was asked. Only that opens
      // the session's window.
      readonly settle: (isNewAndDone: boolean) => Promise<void>;
    }
  | { readonly kind: 'refused'; readonly why: TapRefusal };

interface TapRequest {
  readonly sessionID: string;
  readonly purpose: TapPurpose;
}

interface GivenTap extends TapRequest {
  // What the browser's passkey answered.
  readonly evidence: unknown;
}

export interface TapPort {
  readonly ask: (request: TapRequest) => Promise<AskedTap>;

  // One try uses the options up, passed or failed.
  readonly verify: (request: GivenTap) => Promise<VerifiedTap>;

  // The presence of the session's window, for an act that brings no tap, or null when none is open.
  readonly readWindow: (sessionID: string) => Promise<Presence | null>;

  // Whether any passkey can answer in a browser at nixie's address.
  readonly readHasPasskey: () => Promise<boolean>;
}

// The host code that signed this session in, while it lasts, or one that was typed, or a tap asked for
// with the purpose add-passkey.
type AllowedBy =
  | { readonly kind: 'sign-in-code' }
  | { readonly kind: 'host-code'; readonly code: string }
  | { readonly kind: 'tap'; readonly evidence: unknown };

// bad-address: the address has no host name, or is neither https nor localhost. other-address: a live
// passkey belongs to an address nixie had before, and endsOthers is the way on, as for too-many.
// session-changed: the session ended, or it isn't one of the user's own browsers.
export type PasskeyRefusal =
  | 'bad-address'
  | 'other-address'
  | 'too-many'
  | 'bad-code'
  | 'code-used'
  | 'no-proof'
  | 'lapsed'
  | 'session-changed';

export type AddedPasskey =
  | {
      readonly kind: 'added';
      readonly passkeyID: string;

      // The label of each passkey that this one replaced, or null for one that can't be read.
      readonly ended: readonly (string | null)[];
    }
  | { readonly kind: 'refused'; readonly why: PasskeyRefusal };

interface PasskeyRequest {
  readonly sessionID: string;
  readonly by: AllowedBy;

  // Ends every other passkey in the write that stores this one. It takes a host code.
  readonly endsOthers: boolean;
}

type BegunPasskey =
  | { readonly kind: 'begun'; readonly options: PasskeyOptions }
  | { readonly kind: 'refused'; readonly why: PasskeyRefusal };

interface MadePasskey {
  readonly sessionID: string;
  readonly clientActionID: string;
  readonly response: unknown;

  // Null names the passkey after the browser that adds it.
  readonly label: string | null;
}

export interface PasskeyPort {
  readonly begin: (request: PasskeyRequest) => Promise<BegunPasskey>;

  // A repeat under the same clientActionID answers what the first one did.
  readonly finish: (request: MadePasskey) => Promise<AddedPasskey>;
}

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

  // Each opens a transaction of its own, so never call one inside another.
  readonly taps: TapPort;
  readonly passkeys: PasskeyPort;

  // Whether a presence meets the level that an action takes, for the rules. It compares no time.
  readonly isPresent: (presence: Presence, level: TapLevel) => boolean;

  // As the distribution declared them, the first kind first.
  readonly sessionKinds: DevicesOptions['sessionKinds'];

  // The distribution's policy, which then judges no action of a session that has ended, and hears of
  // no tap whose passkey or window has.
  readonly guard: (policy: Policy) => Policy;

  // These run in the caller's transaction.
  readonly isSessionLive: WiredReadPort<[sessionID: string], boolean>;
  readonly readDeviceName: WiredReadPort<[sessionID: string], string | null>;
}

// What lets a session add a passkey: the code that signed it in, a code that was typed, or a tap of a
// passkey it already has.
export type SetUpAllowance =
  | { readonly kind: 'sign-in-code' }
  | { readonly kind: 'host-code'; readonly codeDigest: string }
  | { readonly kind: 'passkey'; readonly passkeyID: string };

export interface SetUp {
  readonly sessionID: string;
  readonly origin: string;
  readonly firstKind: string;
  readonly endsOthers: boolean;
  readonly by: SetUpAllowance;
}
