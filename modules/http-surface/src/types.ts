import type {
  ContractInputs,
  ContractOutputs,
  TapAnswer,
  WireActionResult,
  WireListing,
  WirePreview,
} from '@heynixie/contract';
import type { ActionID, Actor, Clock, JsonObject, JsonValue, Log } from '@heynixie/kernel';
import type { LiveHub, hubKey } from './live/hub-key.ts';

interface SubjectRef {
  readonly type: string;
  readonly id: string;
}

// Opaque proof that a transport verified, such as a passkey tap bound to an input's digest.
export interface Presence {
  readonly transport: string;
  readonly evidence: JsonValue;
}

export interface Listing extends WireListing {
  readonly toolName: string | null;
}

// An event's clear part, as the log hands it to a follower.
export interface EventEnvelope {
  readonly seq: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly { readonly role: string; readonly target: SubjectRef }[];
  readonly clear: Readonly<Record<string, unknown>>;
  readonly origin: 'native' | 'imported';
  readonly payload: { readonly kind: 'present' } | { readonly kind: 'erased' };
}

export type DigestResult =
  | {
      readonly kind: 'parsed';
      readonly inputDigest: string;

      // the input as the operation reads it, which is what the key of a tap is looked up by
      readonly input: unknown;
    }
  | {
      readonly kind: 'invalid';
      readonly issues: readonly {
        readonly path: readonly (string | number)[];
        readonly message: string;
      }[];
    };

export interface ActOptions {
  // Hears the action's ID in the write that starts it, before any of its work runs.
  readonly onStarted?: (actionID: ActionID) => void;

  // Names the action for good, so a repeat under the same key acts no second time.
  readonly once?: string;
  readonly presence?: Presence;
  readonly waitForOutcomeMs?: number;
  readonly signal?: AbortSignal;
}

// Other input came under a key that already acted.
export interface Diverged {
  readonly kind: 'diverged';
  readonly operation: string;
  readonly once: string;
}

// What the transport needs of a capability. The kernel's capability fits it as it is.
export interface OperationCapability {
  // One operation the session may ask for, by its name, or null.
  readonly findListing: (name: string) => Listing | null;
  readonly actByName: (
    name: string,
    input: unknown,
    options?: ActOptions,
  ) => Promise<WireActionResult | Diverged>;

  // False for an operation whose repeat can't give its result again, such as a new secret.
  readonly isResultKept: (name: string) => boolean;

  // What the action under the key became, or null when none began. It never acts.
  readonly findAction: (name: string, once: string) => Promise<WireActionResult | Diverged | null>;
  readonly digest: (name: string, input: unknown) => DigestResult;
  readonly follow: (afterSeq: number, signal: AbortSignal) => AsyncIterable<EventEnvelope>;
}

// The session could not be read, or its use not recorded.
export interface FailedCheck {
  readonly kind: 'failed';
  readonly step: 'read-session' | 'record-use';
  readonly error: unknown;
}

// How a session is locked: not at all, by a lock you pressed, or by itself after its idle time.
export type LockedBy = 'open' | 'by-user' | 'idle';

export type CheckedSession =
  | {
      readonly kind: 'live';

      // Null for a token that the settings hold, which has no session.
      readonly sessionID: string | null;
      readonly sessionKind: string;
      readonly lock: LockedBy;
    }

  // The ended session, or null for a token nixie never issued.
  | { readonly kind: 'refused'; readonly sessionID: string | null }
  | { readonly kind: 'stopped' }
  | FailedCheck;

interface CheckOptions {
  // open is for a feed, a page that says it is on screen, or a file still being sent. None of them is
  // a use of the session.
  readonly for: 'call' | 'open';
}

interface WaitRequest {
  readonly sessionID: string;

  // With ended, a lock doesn't answer the wait.
  readonly until: 'ended' | 'locked';
  readonly signal: AbortSignal;

  // Hears of the close before the wait answers, in the same moment that the wait ends.
  readonly onClose?: (close: 'ended' | 'locked') => void;
}

interface SessionKind {
  readonly name: string;

  // Who a session of the kind acts as, so a client can tell its own actions and messages apart.
  readonly actor: Actor;
  readonly hasFeed?: true;
}

type SessionOutputs = ContractOutputs['session'];

type TapPurpose =
  | { readonly kind: 'act'; readonly operation: string; readonly inputDigest: string }
  | { readonly kind: 'unlock'; readonly lockNumber: number }
  | { readonly kind: 'add-passkey' };

interface TapRequest {
  readonly sessionID: string;
  readonly purpose: TapPurpose;
}

interface GivenTap extends TapRequest {
  readonly evidence: unknown;
}

type VerifiedTap =
  | {
      readonly kind: 'tapped';
      readonly passkeyID: string;
      readonly presence: Presence;

      // Opens the session's window when the act newly did what was asked.
      readonly settle: (isNewAndDone: boolean) => Promise<void>;
    }
  | {
      readonly kind: 'refused';
      readonly why: Extract<TapAnswer, { kind: 'tap-refused' }>['why'];
    };

type AskedTap = Extract<SessionOutputs['askTap'], { kind: 'asked' }>;

interface TapPort {
  // salt is what the passkey derives a key from, for an act that has to do with a key.
  readonly ask: (
    request: TapRequest & { readonly salt?: string },
  ) => Promise<
    Omit<AskedTap, 'tapKey'> | Extract<SessionOutputs['askTap'], { kind: 'no-passkey' }>
  >;

  // One try uses up what was asked, passed or failed.
  readonly verify: (request: GivenTap) => Promise<VerifiedTap>;

  // The presence of the window that an earlier tap opened, or null when none is open.
  readonly readWindow: (sessionID: string) => Promise<Presence | null>;
  readonly readHasPasskey: () => Promise<boolean>;
}

type BeginInput = ContractInputs['session']['beginPasskey'];

type FinishInput = ContractInputs['session']['finishPasskey'];

interface PasskeyPort {
  readonly begin: (
    request: BeginInput & { readonly sessionID: string; readonly salt?: string },
  ) => Promise<SessionOutputs['beginPasskey']>;
  readonly finish: (
    request: Omit<FinishInput, 'keyCopy'> & {
      readonly sessionID: string;
      readonly keyCopy?: NonNullable<FinishInput['keyCopy']>;
    },
  ) => Promise<SessionOutputs['finishPasskey']>;
}

type TapKeyNeeds = NonNullable<AskedTap['tapKey']>;

// The action that a tap's key is for: one that waits on a card, or the one that this call starts.
type KeyFor = { readonly actionID: ActionID } | 'this-call';

interface NamedAct {
  readonly operation: string;
  readonly input: unknown;
}

interface GivenKey {
  readonly keyID: string;
  readonly key: string;

  // The passkey whose tap came with the key.
  readonly passkeyID: string;
}

// What the transport needs of whoever keeps values sealed under a key that only a passkey opens.
export interface TapKeysPort {
  // null for an act that has to do with no key.
  readonly readNeeds: (act: NamedAct) => Promise<(TapKeyNeeds & { readonly for: KeyFor }) | null>;

  // Holds the key for its one action while the work runs, and until that action ends. The work's
  // answer says whether the call newly did what was asked. Refused, the work never ran.
  readonly run: (
    given: GivenKey,
    keyFor: KeyFor,
    work: (noteAction: (actionID: ActionID) => void) => Promise<boolean>,
  ) => Promise<{ readonly kind: 'ran' | 'refused' }>;

  // What a new passkey needs to get a copy of the key that the others hold, or null while none holds
  // one.
  readonly readCopies: () => Promise<Pick<TapKeyNeeds, 'copies' | 'salt'> | null>;
}

// What the transport needs of the devices service. A check records no action, so a client that calls
// or follows adds nothing to the log by it, but for a session's use, once an hour.
export interface SessionPort {
  // The first kind is the user's own browser. Only it has a feed, and only it signs in again.
  readonly sessionKinds: readonly [SessionKind, ...SessionKind[]];
  readonly sessions: {
    readonly check: (token: string, options: CheckOptions) => Promise<CheckedSession>;

    // Whether a sign-in with the code can succeed, asked before the sign-in is recorded.
    readonly checkCode: (code: string) => Promise<'closed' | 'open' | 'stopped'>;
    readonly readDeviceName: (sessionID: string) => Promise<string | null>;

    // Null for a session that has ended.
    readonly readLock: (sessionID: string) => Promise<SessionOutputs['current']['lock'] | null>;
  };
  readonly taps: TapPort;
  readonly passkeys: PasskeyPort;
  readonly recordRefusedToken: (sessionID: string | null) => Promise<void>;

  // The operations that sign a browser in and out, by the names the devices service gives them.
  readonly operations: { readonly enrol: string; readonly signOut: string };

  // Resolves once the session has ended or, when asked for, is locked, at once when it already is.
  readonly waitForClose: (request: WaitRequest) => Promise<'ended' | 'locked'>;

  // How a session closed that something waits on until its lock, or null while it is open. It answers
  // at once, where the wait tells of it a moment later.
  readonly findClose: (sessionID: string) => 'ended' | 'locked' | null;
  readonly unlock: (
    request: ContractInputs['session']['unlock'] & { readonly sessionID: string },
  ) => Promise<SessionOutputs['unlock']>;
  readonly recordInput: (
    sessionID: string,
    lockNumber: number,
  ) => Promise<SessionOutputs['recordInput']>;

  // Whether a session that is locked that way may still run the operation.
  readonly canRunLocked: (operation: string, lockedBy: Exclude<LockedBy, 'open'>) => boolean;
}

// Finishes a sign-in to an outside service, for the session that started it. The secrets service has it.
export type FinishSignIn = (
  asked: ContractInputs['session']['finishSignIn'] & { readonly sessionID: string },
) => Promise<SessionOutputs['finishSignIn']>;

// Who sent a request, as the distribution picks a capability by.
export type Caller =
  | SessionCaller

  // A token that the settings hold. Its name is its kind of session.
  | { readonly kind: 'reader'; readonly name: string }

  // For session.enrol alone, before there is a session.
  | { readonly kind: 'signed-out' };

export interface SessionCaller {
  readonly kind: 'session';
  readonly sessionID: string;
  readonly sessionKind: string;
}

// The caller's own capability. Its actions name the session as their cause.
export type OpenCapability = (caller: Caller) => OperationCapability;

// Why the bytes of an upload were not stored, which the answer passes on as it is.
interface UploadRefusal {
  readonly kind: 'no-upload' | 'not-what-it-said' | 'unreadable' | 'too-big' | 'too-long';
}

// One feature's downloads, whose bytes go round the operation that decides on them.
export interface DownloadPort {
  readonly operation: string;
  readonly toInput: (id: string) => JsonObject;

  // The bytes of one whose operation answered done.
  readonly readOpened: FilesPort['readOpened'];
}

// The bytes of files, which go round the two operations that decide on them.
export interface FilesPort {
  readonly operations: { readonly upload: string; readonly open: string };

  // The name comes with the bytes, so no action holds it.
  readonly writeUpload: (
    fileID: string,
    upload: NamedBytes,
  ) => Promise<{ readonly kind: 'stored' } | UploadRefusal>;

  // The bytes of a file whose open operation answered done.
  readonly readOpened: (fileID: string) => Promise<OpenedFile>;

  // The same as a small WebP, or no-thumbnail for a file that is no picture.
  readonly readThumbnail: (
    fileID: string,
  ) => Promise<OpenedFile | { readonly kind: 'no-thumbnail' }>;
}

interface NamedBytes {
  readonly name: string;
  readonly bytes: Uint8Array;
}

type OpenedFile =
  | {
      readonly kind: 'read';
      readonly file: { readonly name: string; readonly mediaType: string };
      readonly bytes: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'missing' | 'damaged' };

// The pages that show a thread, for a feature that works only while somebody looks.
export interface Watchers {
  // How many feeds said within 90 seconds that they show the thread.
  readonly read: (threadID: string) => number;

  // Runs onChange each time a count may have changed, until the returned function is called.
  readonly subscribe: (onChange: () => void) => () => void;
}

interface FeaturePreview {
  readonly threadID: string;
  readonly value: JsonValue;
}

// One step of a running turn.
export type TurnPreview = Exclude<WirePreview, { kind: 'feature' }>;

// Every open feed of the web server, made before the features that send to it.
export interface LiveFeeds {
  readonly watchers: Watchers;

  // When a page of any session last said that it was on screen, or null when none has since nixie
  // started. A lock forgets it for that session. An open feed alone never counts.
  readonly readLastShownAtMs: () => number | null;

  // Sends what a feature is doing now to each page that listens, under the feature's name. Nothing
  // keeps it, and one past 4 KB is dropped with a warning.
  readonly previewsFor: (name: string) => (preview: FeaturePreview) => void;

  // Sends a step of a running turn. Best effort: a feed that is not open misses it.
  readonly writeTurnPreview: (preview: TurnPreview) => void;
  readonly [hubKey]: LiveHub;
}

// A two-way connection of a feature, which a page opens at /rpc/connect/<operation>.
export interface LiveConnection {
  // Runs first, as the session that asks, so the rules and the record cover the connection. Anything
  // but done closes it.
  readonly operation: string;

  // How much a client may leave unread before it is cut off. 1 MiB when left out.
  readonly maxWaitingBytes?: number;

  // A lock leaves it open. Its feature ends it for a lock you press, which it hears of from devices.
  readonly staysWhenLocked?: true;

  // Gets what the operation answered. The page has that already, as the first message.
  readonly open: (value: unknown, socket: ConnectionSocket) => ConnectionHandlers;
}

export interface ConnectionSocket {
  readonly sessionID: string;

  // False once the connection has ended, and then nothing was sent.
  readonly send: (data: string | Uint8Array) => boolean;
  readonly readWaitingBytes: () => number;
  readonly close: () => void;
}

export interface ConnectionHandlers {
  readonly receive: (data: string | Uint8Array) => void;

  // Runs once, whoever ended the connection.
  readonly closed: () => void;
}

// A feature's page that nixie's own pages show in a frame, at /rpc/pages/<name>/<path>.
export interface FramePage {
  readonly name: string;

  // Gets the path as the address has it, after the name. No session comes with it, so whatever the
  // path holds, such as a ticket, is the only permission. Null answers 404.
  readonly answer: (path: string, asked: FrameRequest) => Promise<FrameAnswer | null>;
}

interface FrameRequest {
  // nixie's own address, for the page to load from.
  readonly origin: string;
}

export interface FrameAnswer {
  readonly body: string | Uint8Array<ArrayBuffer>;
  readonly mediaType: string;

  // Left out, the page loads nothing and runs nothing.
  readonly policy?: FramePolicy;
}

// What an HTML page may load, each as a whole origin. Its own inline scripts and styles run too.
export interface FramePolicy {
  readonly scripts?: readonly string[];
  readonly styles?: readonly string[];

  // These two also take 'data:', for a picture or a font that a style holds in itself.
  readonly images?: readonly string[];
  readonly fonts?: readonly string[];
  readonly connects?: readonly string[];
}

// The socket of one connection, which the listener holds.
export interface ServerSocket {
  readonly send: (data: string | Uint8Array) => void;

  // What the client has not taken yet.
  readonly readWaitingBytes: () => number;
  readonly ping: () => void;
  readonly close: (code: number) => void;
}

// What the listener tells of one socket.
export interface SocketEvents {
  readonly opened: (socket: ServerSocket) => void;
  readonly received: (data: string | Uint8Array) => void;

  // The client answered a ping.
  readonly answered: () => void;
  readonly closed: () => void;
}

// Turns the request into an open socket. False when it can't, such as for a client that has gone.
export type AcceptSocket = (events: SocketEvents) => boolean;

export interface HTTPTransportOptions {
  readonly openCapability: OpenCapability;

  // The operations to show the caller's client now.
  readonly listOffered: (caller: Caller) => Promise<readonly Listing[]>;
  readonly live: LiveFeeds;
  readonly signIn: SessionPort;

  // Left out by a distribution where no key goes with a tap.
  readonly tapKeys?: TapKeysPort;
  readonly readHeadSeq: () => Promise<number>;

  // The previews that hold as a client connects, such as the running turn, in the order it hears them.
  readonly readCurrentPreviews: () => Promise<readonly WirePreview[]>;
  readonly clock: Clock;

  // How often an open feed checks its session again, for one that went unused for too long.
  readonly sessionRecheckMs: number;

  // The bytes of uploads and opened files, or null for a nixie that takes no files.
  readonly files: FilesPort | null;

  // Or null for a nixie where no feature signs in through your browser.
  readonly finishSignIn: FinishSignIn | null;

  // The connections and the framed pages of the features that this nixie has.
  readonly connections: readonly LiveConnection[];
  readonly framePages: readonly FramePage[];

  // The address that a browser opens nixie at, or null to go by each request's own host.
  readonly origin: string | null;

  // What features let a page download beside files, each at /rpc/files/<name>/<id>.
  readonly downloads?: Readonly<Record<string, DownloadPort>>;

  // Gets a line for each failure that no response explains, such as a failed session check.
  readonly log: Log;
}

export interface HTTPTransport {
  // Answers one HTTP request. Opens no socket: the caller serves it where it chooses.
  readonly answerRequest: (request: Request) => Promise<Response>;

  // Answers a request for a WebSocket. Null once accept has taken the request over.
  readonly answerConnection: (request: Request, accept: AcceptSocket) => Promise<Response | null>;

  // Ends every feed and connection, and each one opened later. A request under way still gets its answer.
  readonly stop: () => void;
}

// The session of one request, as its token was checked.
export interface RequestSession {
  readonly sessionID: string;
  readonly sessionKind: string;
  readonly tokenSource: 'cookie' | 'bearer';

  // Kept only for this request, so a long feed can check its session again.
  readonly token: string;

  // As the request came in.
  readonly lock: LockedBy;
}

export type SignIn =
  | { readonly kind: 'signed-in'; readonly session: RequestSession }
  | { readonly kind: 'reader'; readonly name: string }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'stopped' }
  | FailedCheck;

export interface RequestContext {
  readonly request: Request;

  // As the request came. A handler takes the session that the implementer checked in its place.
  readonly uncheckedSignIn: SignIn;

  // Filled by oRPC's response headers plugin, so a procedure can set or drop the session cookie.
  readonly resHeaders?: Headers;
}

// Why a feed closes: its session ended, its browser was locked, or nixie stops. After the last two the
// page keeps its session. A wait that failed reads as a lock, and the page asks how it stands.
export type FeedEnd = 'signed-out' | 'locked' | 'stopped';
