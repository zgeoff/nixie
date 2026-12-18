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
  readonly once?: string;
  readonly signal?: AbortSignal;
}

// A key used again with other input.
interface Diverged {
  readonly kind: 'diverged';
  readonly operation: string;
  readonly once: string;
}

// What the transport needs of a capability. The kernel's capability fits it as it is.
export interface OperationCapability {
  // Who the caller acts as, so a client can tell its own actions and messages apart.
  readonly actor: Actor;
  readonly list: () => readonly Listing[];
  readonly actUnchecked: (
    name: string,
    input: unknown,
    options?: ActOptions,
  ) => Promise<WireActionResult | Diverged>;
  readonly digest: (name: string, input: unknown) => DigestResult;
  readonly follow: (afterSeq: number, signal: AbortSignal) => AsyncIterable<EventEnvelope>;
}

export type CheckedSession =
  | {
      readonly kind: 'live';
      readonly sessionID: string;

      // What this session may do. Its cause names the session, so every action says which one asked.
      readonly capability: OperationCapability;
    }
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

// Sessions as the distribution keeps them. check records a routine action, which activity leaves
// out, so following and signing in leave no noise there.
export interface SessionPort {
  readonly check: (token: string) => Promise<CheckedSession>;
  readonly enrol: (input: EnrolInput) => Promise<Enrolled>;
  readonly signOut: (sessionID: string) => Promise<SignedOut>;
}

export interface PresenceAsk {
  readonly sessionID: string;
  readonly operation: string;
  readonly inputDigest: string;
}

export interface PresenceCheck extends PresenceAsk {
  readonly evidence: unknown;
}

// What the user's authenticator signs, and which site it signs for.
export interface IssuedChallenge {
  readonly challenge: string;
  readonly rpID: string;
  readonly timeoutMs: number;
}

// How a transport proves that the user is there. Each challenge is for one action of one session.
export interface PresencePort {
  // null while the user has nothing to tap with
  readonly issue: (asked: PresenceAsk) => Promise<IssuedChallenge | null>;
  readonly verify: (check: PresenceCheck) => Promise<Presence | null>;
}

export interface TransportPorts {
  readonly sessions: SessionPort;

  // What the features serve that isn't one call and one answer.
  readonly liveConnections: readonly LiveConnection[];
  readonly framePages: readonly FramePage[];

  // Files in and out, or null when the distribution has none.
  readonly files: FilesWeb | null;

  // Only a session that reaches this operation sees the model's previews.
  readonly previewOperation: string;
  readonly readHeadSeq: () => Promise<number>;
  readonly presence: PresencePort | null;
  readonly clock: Clock;

  // How often an open stream checks its session again, for a revoke made anywhere else.
  readonly sessionRecheckMs: number;

  // Prints a failure that no response explains, such as a failed session check. A line names the
  // reason and never the session token.
  readonly printFailure: (line: string) => void;
}

// An open connection, as the feature that declared it holds it.
export interface ConnectionSocket {
  // false when the client reads too slowly, and the connection has ended
  readonly send: (data: string | Uint8Array<ArrayBuffer>) => boolean;
  readonly close: () => void;
}

export interface ConnectionHandlers {
  readonly receive: (data: string | Uint8Array<ArrayBuffer>) => void;

  // Runs once, whoever ends the connection: the client, the feature or the end of the session.
  readonly closed: () => void;
}

// A live two-way connection. It opens by running its operation as the session that asks, so who may
// open it, the ruling and the record are the operation's. After that it carries only bytes.
export interface LiveConnection {
  readonly operation: string;
  readonly open: (value: unknown, socket: ConnectionSocket) => ConnectionHandlers;
}

// Pages a browser loads by itself, such as a frame, with no session and no client header. The route
// checks each request, such as by a ticket in its path.
export interface FramePage {
  readonly name: string;
  readonly answer: (path: string, request: Request) => Promise<Response>;
}

export interface HTTPTransport {
  // Answers one HTTP request. Opens no socket: the caller serves it where it chooses.
  readonly answerRequest: (request: Request) => Promise<Response>;

  // Opens a live connection for a request under /rpc/connect/, or answers why not.
  readonly openConnection: (
    request: Request,
    server: Bun.Server<ConnectionData>,
  ) => Promise<Response | undefined>;
  readonly websocket: Bun.WebSocketHandler<ConnectionData>;

  // Pass to the model loop as its update subscriber. Best effort: a stream that is not open misses it.
  readonly writePreview: (preview: WirePreview) => void;
}

export interface ConnectionData {
  readonly caller: Caller;
  readonly connection: LiveConnection;

  // what the operation that opened it answered
  readonly value: unknown;
  handlers: ConnectionHandlers | null;
  readonly ended: AbortController;
}

export interface Caller {
  readonly sessionID: string;
  readonly capability: OperationCapability;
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
