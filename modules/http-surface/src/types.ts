import type { WireActionResult, WireListing, WirePreview } from '@heynixie/contract';
import type { Actor, Clock, JsonValue } from '@heynixie/kernel';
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
  | { readonly kind: 'parsed'; readonly inputDigest: string }
  | {
      readonly kind: 'invalid';
      readonly issues: readonly {
        readonly path: readonly (string | number)[];
        readonly message: string;
      }[];
    };

export interface ActOptions {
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
  readonly list: () => readonly Listing[];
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

export type CheckedSession =
  | { readonly kind: 'live'; readonly sessionID: string }
  | { readonly kind: 'refused' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly reason: string };

type Enrolled =
  | { readonly kind: 'enrolled'; readonly sessionID: string; readonly token: string }
  | { readonly kind: 'invalid-code' }
  | { readonly kind: 'reused' }
  | { readonly kind: 'stopped' };

type SignedOut =
  | { readonly kind: 'signed-out'; readonly signedOutAtMs: number }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'stopped' };

interface EnrolInput {
  readonly clientActionID: string;
  readonly code: string;
  readonly deviceName: string;
}

interface CheckOptions {
  // An open feed is no use of the session, so a check for one records none.
  readonly for: 'call' | 'open';
}

// Sessions as the distribution keeps them. check records no action, so a client that calls or follows
// adds nothing to the log by its checks, but for a session's use, once an hour. A failure's reason is
// printed, so it never holds the token.
export interface SessionPort {
  readonly check: (token: string, options: CheckOptions) => Promise<CheckedSession>;
  readonly enrol: (input: EnrolInput) => Promise<Enrolled>;
  readonly signOut: (sessionID: string) => Promise<SignedOut>;
}

interface PresenceCheck {
  readonly operation: string;
  readonly inputDigest: string;
  readonly evidence: unknown;
}

type VerifyPresence = (request: Request, check: PresenceCheck) => Promise<Presence | null>;

// Who sent a request, as the distribution picks a capability by.
export interface Caller {
  readonly kind: 'session';
  readonly sessionID: string;
}

// The caller's own capability. Its actions name the session as their cause.
export type OpenCapability = (caller: Caller) => OperationCapability;

// Why the bytes of an upload were not stored, which the answer passes on as it is.
interface UploadRefusal {
  readonly kind: 'no-upload' | 'not-what-it-said' | 'unreadable' | 'too-big' | 'too-long';
}

// The bytes of files, which go round the two operations that decide on them.
export interface FilesPort {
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
  // started. An open feed alone never counts.
  readonly readLastShownAtMs: () => number | null;

  // Sends what a feature is doing now to each page that listens, under the feature's name. Nothing
  // keeps it, and one past 4 KB is dropped with a warning.
  readonly previewsFor: (name: string) => (preview: FeaturePreview) => void;

  // Sends a step of a running turn. Best effort: a feed that is not open misses it.
  readonly writeTurnPreview: (preview: TurnPreview) => void;
  readonly [hubKey]: LiveHub;
}

export interface HTTPTransportOptions {
  readonly openCapability: OpenCapability;
  readonly live: LiveFeeds;

  // The actor a session acts as, so a client can tell your own actions and messages apart.
  readonly actor: Actor;
  readonly signedIn: SessionPort;
  readonly readHeadSeq: () => Promise<number>;

  // The previews that hold as a client connects, such as the running turn, in the order it hears them.
  readonly readCurrentPreviews: () => Promise<readonly WirePreview[]>;
  readonly verifyPresence: VerifyPresence | null;
  readonly clock: Clock;

  // How often an open feed checks its session again, for a revoke made anywhere else.
  readonly sessionRecheckMs: number;

  // The bytes of uploads and opened files, or null for a nixie that takes no files.
  readonly files: FilesPort | null;

  // Prints a failure that no response explains, such as a failed session check. A line names the
  // reason and never the session token.
  readonly printFailure: (line: string) => void;
}

export interface HTTPTransport {
  // Answers one HTTP request. Opens no socket: the caller serves it where it chooses.
  readonly answerRequest: (request: Request) => Promise<Response>;

  // Ends every feed with STOPPED, and each one opened later. A request under way still gets its answer.
  readonly stop: () => void;
}

// The session of one request, as its token was checked.
export interface RequestSession {
  readonly sessionID: string;
  readonly tokenSource: 'cookie' | 'bearer';

  // Kept only for this request, so a long feed can check its session again.
  readonly token: string;
}

export type SignIn =
  | { readonly kind: 'signed-in'; readonly session: RequestSession }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly reason: string };

export interface RequestContext {
  readonly request: Request;
  readonly signIn: SignIn;

  // Filled by oRPC's response headers plugin, so a procedure can set or drop the session cookie.
  readonly resHeaders?: Headers;
}
