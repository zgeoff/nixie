import type { WireActionResult, WireListing, WirePreview } from '@heynixie/contract';
import type { FilesWeb } from '@heynixie/files';
import type { Actor, JsonValue } from '@heynixie/kernel';
import type { Clock } from '@zgeoff/std';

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
  readonly presence?: Presence;
  readonly waitForOutcomeMs?: number;
  readonly signal?: AbortSignal;
}

// Only a repeat under a key diverges, and the transport passes no key.
interface Diverged {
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

// Sessions as the distribution keeps them. check records no action, so a client that calls or follows
// adds nothing to the log by its checks, but for a session's use, once an hour.
export interface SessionPort {
  readonly check: (token: string) => Promise<CheckedSession>;
  readonly enrol: (input: EnrolInput) => Promise<Enrolled>;
  readonly signOut: (sessionID: string) => Promise<SignedOut>;
}

interface PresenceCheck {
  readonly operation: string;
  readonly inputDigest: string;
  readonly evidence: unknown;
}

type VerifyPresence = (request: Request, check: PresenceCheck) => Promise<Presence | null>;

export interface TransportPorts {
  // Your capability, bound to this transport.
  readonly you: OperationCapability;

  // The same, for what you do on one signed-in device, whose session each action names as its cause.
  readonly youOn: (sessionID: string) => Pick<OperationCapability, 'actByName'>;

  // The actor your capability acts as, so a client can tell your own actions and messages apart.
  readonly actor: Actor;
  readonly sessions: SessionPort;
  readonly readHeadSeq: () => Promise<number>;

  // The previews that hold as a client connects, such as the running turn, in the order it hears them.
  readonly readCurrentPreviews: () => Promise<readonly WirePreview[]>;
  readonly verifyPresence: VerifyPresence | null;
  readonly clock: Clock;

  // How often an open stream checks its session again, for a revoke made anywhere else.
  readonly sessionRecheckMs: number;

  // The bytes of uploads and opened files, or null for a nixie that takes no files.
  readonly files: FilesWeb | null;

  // Prints a failure that no response explains, such as a failed session check. A line names the
  // reason and never the session token.
  readonly printFailure: (line: string) => void;
}

export interface HTTPTransport {
  // Answers one HTTP request. Opens no socket: the caller serves it where it chooses.
  readonly answerRequest: (request: Request) => Promise<Response>;

  // Pass to the model loop as its update subscriber. Best effort: a stream that is not open misses it.
  readonly writePreview: (preview: WirePreview) => void;
}

export interface Caller {
  readonly sessionID: string;
  readonly tokenSource: 'cookie' | 'bearer';

  // Kept only for this request, so a long stream can check its session again.
  readonly token: string;
}

export type SignIn =
  | { readonly kind: 'signed-in'; readonly caller: Caller }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly reason: string };

export interface RequestContext {
  readonly request: Request;
  readonly signIn: SignIn;

  // Filled by oRPC's response headers plugin, so a procedure can set or drop the session cookie.
  readonly resHeaders?: Headers;
}
