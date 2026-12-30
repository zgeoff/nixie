import type {
  ActionID,
  FeatureNetwork,
  SealedSecret,
  SubjectID,
  WiredRead,
} from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import type { ReadRecord, Threads } from '@heynixie/threads';
import type { WATCHED_EVENTS } from './constants.ts';
import type { sessionHappened } from './telling/session-happened.ts';

// gone: out of reach.
export type SessionState = 'running' | 'waiting' | 'idle' | 'ended' | 'gone';

export type NoteLabel = 'progress' | 'blocked' | 'decision';

export type WatchedEvent = (typeof WATCHED_EVENTS)[number];

// What a session's history holds.
export type HappenedKind =
  | SessionState
  | NoteLabel
  | 'answered'
  | 'unanswered'

  // A start that may have reached the service, whose session nixie can't name.
  | 'lost';

// ---------------------------------------------------------------------------------------------
// The outside service, which an adapter reaches.

// One piece of work with the service, over the network of that work.
export interface ServiceLine {
  readonly url: string;

  // The name nixie signs in with, for logs and errors.
  readonly principal: string;
  readonly network: FeatureNetwork;
  readonly key: SealedSecret;
  readonly signal: AbortSignal;
}

// A reason is the service's own code or a few words, and never text of a session.
export type ServiceReply<Value> =
  | { readonly kind: 'ok'; readonly value: Value }

  // The service has no such session, or no longer has it.
  | { readonly kind: 'missing' }
  | { readonly kind: 'key-refused'; readonly reason: string }

  // The service did nothing. canClear: the same call may work later.
  | { readonly kind: 'refused'; readonly reason: string; readonly canClear: boolean }

  // The call may have reached it.
  | { readonly kind: 'unknown'; readonly reason: string };

interface SessionBrief {
  readonly name: string;

  // The session's first input, with no words of nixie's own around it.
  readonly prompt: string;
  readonly repo: { readonly url: string; readonly ref: string };
  readonly target: string;
  readonly agent: string | null;
  readonly model: string | null;
}

export interface ReachableSession {
  readonly sessionID: string;
  readonly target: string;

  // Words of the session's own.
  readonly name: string;
  readonly folder: string;
  readonly state: SessionState;
}

export interface SessionTurn {
  readonly user: string;
  readonly assistant: string;
  readonly tools: readonly string[];
}

export interface SessionRead {
  readonly target: string;
  readonly name: string;
  readonly state: SessionState;

  // What it waits for an answer to, or null.
  readonly question: string | null;

  // The final reply of its latest finished turn.
  readonly lastReply: string | null;

  // Null unless it was asked for.
  readonly prompt: string | null;

  // Oldest first. Empty when none were asked for, and null when the session keeps none to read.
  readonly turns: readonly SessionTurn[] | null;
}

// One entry of the service's event trail. The key is the service's own, and unique for one event.
export type TrailEvent = {
  readonly key: string;
  readonly sessionID: string;
  readonly atMs: number;
} & (
  | { readonly kind: 'note'; readonly label: NoteLabel; readonly text: string }
  | { readonly kind: 'answered'; readonly messageRef: string; readonly text: string }
  | { readonly kind: 'unanswered'; readonly messageRef: string; readonly text: string }

  // Anything else that names the session, after which its state is worth a look.
  | { readonly kind: 'touched' }
);

export interface TrailPage {
  readonly cursor: string;

  // Empty once the read has caught up, and never empty while more can be read at once.
  readonly events: readonly TrailEvent[];
}

interface ReadOptions {
  readonly prompt: boolean;

  // How many of the newest turns to give, or 0 for none.
  readonly turns: number;
}

export interface TrailOptions {
  readonly cursor: string;
  readonly waitMs: number;
}

export interface SessionMenu {
  readonly text: string;
  readonly options: readonly {
    readonly number: number;
    readonly label: string;
    readonly isTicked: boolean | null;
    readonly isPicked: boolean;
  }[];
  readonly token: string;
}

export type MenuChoice = { readonly token: string } & (
  | { readonly option: number; readonly label: string }
  | { readonly isDismissed: true }
);

export interface MenuAnswer {
  readonly menu: SessionMenu | null;
  readonly pressed: string | null;
}

export interface CodingService {
  // The newest place in the event trail.
  readonly readCursor: (line: ServiceLine) => Promise<ServiceReply<string>>;

  // The same key again starts nothing new, and answers with the session that it started.
  readonly start: (
    line: ServiceLine,
    brief: SessionBrief,
    key: string,
  ) => Promise<ServiceReply<{ readonly sessionID: string; readonly state: SessionState }>>;
  readonly read: (
    line: ServiceLine,
    sessionID: string,
    options: ReadOptions,
  ) => Promise<ServiceReply<SessionRead>>;

  // Leaves out a machine that doesn't answer, and is refused when none does.
  readonly list: (
    line: ServiceLine,
    targets: readonly string[],
  ) => Promise<ServiceReply<readonly ReachableSession[]>>;

  // Types the text into the session and presses Enter. It takes no key, so a repeat types it twice.
  readonly steer: (
    line: ServiceLine,
    sessionID: string,
    text: string,
  ) => Promise<ServiceReply<null>>;

  readonly readMenu: (
    line: ServiceLine,
    sessionID: string,
  ) => Promise<ServiceReply<SessionMenu | null>>;
  readonly choose: (
    line: ServiceLine,
    sessionID: string,
    choice: MenuChoice,
  ) => Promise<ServiceReply<MenuAnswer>>;

  // canClear for a session that still loads and can't take a message yet.
  readonly message: (
    line: ServiceLine,
    sessionID: string,
    text: string,
    key: string,
  ) => Promise<ServiceReply<{ readonly messageRef: string }>>;
  readonly stop: (line: ServiceLine, sessionID: string) => Promise<ServiceReply<null>>;

  // Answers at the first event after the cursor, or with none once waitMs is over.
  readonly readEvents: (
    line: ServiceLine,
    options: TrailOptions,
  ) => Promise<ServiceReply<TrailPage>>;
}

// ---------------------------------------------------------------------------------------------
// The feature.
export interface CodingSettings {
  // How long a steer or a message waits for its outcome.
  readonly toolWaitMs: number;

  // What wakes the thread for a session whose start or join names no events.
  readonly wakeStarted: readonly WatchedEvent[];
  readonly wakeJoined: readonly WatchedEvent[];
}

export interface CodingOptions {
  readonly service: CodingService;
  readonly settings?: Partial<CodingSettings>;

  // After how many rounds a session's messages wait for the thread's next turn, or 0 for never. It is
  // read each time, because you can change it while nixie runs.
  readonly wakeLimit: (wired: WiredRead) => Promise<number>;

  // Finds what last woke a thread.
  readonly readRecord: ReadRecord;
}

type Keys = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

type SessionMessages = Threads<{ readonly happened: typeof sessionHappened }>;

export interface CodingParts {
  readonly service: CodingService;
  readonly settings: CodingSettings;
  readonly keys: Keys;
  readonly threads: Pick<SessionMessages, 'deliver' | 'readThread'>;
  readonly wakeLimit: CodingOptions['wakeLimit'];
  readonly readRecord: ReadRecord;
}

export type CodingID = SubjectID<'coding.session'>;

export interface ConnectedService {
  readonly serviceID: string;
  readonly url: string;
  readonly origin: string;
  readonly within: string | null;
  readonly targets: readonly string[];
  readonly agent: string | null;
  readonly principal: string;
  readonly keyRef: string;
  readonly connectedBy: ActionID;

  // The one saved place in the event trail, or null before the first session is followed.
  readonly cursor: string | null;

  // Why the service last refused the key, until it takes it again.
  readonly keyRefused: string | null;
}

interface ServiceRow {
  service_id: string;
  url: string;
  origin: string;
  within_range: string | null;

  // JSON: the machines, the usual one first.
  targets: string;
  agent: string | null;
  principal: string;
  key_ref: string;
  connected_by: string;
  cursor: string | null;
  key_refused: string | null;
}

type SessionHow = 'found' | 'started' | 'joined';

// starting: its start is still out. failed: the start failed, and no session exists. lost: the start
// may have reached the service, and nixie has no name for the session.
export type StoredState = SessionState | 'starting' | 'failed' | 'lost';

export interface SessionRow {
  session_id: string;

  // The service's own ID, or null before a start lands. Unique among the followed ones.
  external_id: string | null;
  how: SessionHow;
  state: StoredState;
  is_followed: 0 | 1;
  is_closed: 0 | 1;
  is_stop_wanted: 0 | 1;

  // Whose step started or joined it, or null when no thread did.
  thread_id: string | null;

  // JSON: the events that wake the thread.
  watched: string;

  // The event that seals its name and brief.
  words_event_id: string;

  // The event that seals its repository, or null for one that nixie didn't start.
  start_event_id: string | null;

  // The action that starts it, or null.
  action_id: string | null;
  target: string | null;

  // The place in the trail that its start took, until a read from there has caught up.
  cursor: string | null;

  // The event that seals what it waits for, or null while it waits for nothing.
  question_event_id: string | null;
  last_event_at_ms: number | null;
  since_ms: number;
}

export interface HistoryRow {
  event_id: string;
  seq: number;
  session_id: string;
  kind: HappenedKind;
  at_ms: number;

  // The service's own key for the event, or null for one that nixie saw itself.
  event_key: string | null;
  message_ref: string | null;

  // due: whoever hears it hasn't yet. quiet: nobody hears it.
  telling: 'due' | 'told' | 'quiet';
  wakes: 0 | 1;
}

// waiting: its send is still out. unsure: nobody knows whether it reached the session.
export type MessageState = 'waiting' | 'sent' | 'failed' | 'unsure';

// A message that you wrote to a session.
interface MessageRow {
  action_id: string;
  session_id: string;
  seq: number;
  at_ms: number;

  // The event that seals its text.
  words_event_id: string;
  state: MessageState;
}

// A message that waits for an answer.
interface QuestionRow {
  action_id: string;
  session_id: string;

  // The thread that asked, or null for you.
  thread_id: string | null;

  // Where in the log it was asked.
  asked_seq: number;

  // The service's ID for the message, or null while its send is out.
  message_ref: string | null;
}

// How often in a row one session woke one thread that wrote to it.
interface RoundsRow {
  session_id: string;
  thread_id: string;
  rounds: number;

  // The newest message that woke the thread and that no session sent, as the last wake found it.
  message_id: string | null;

  // Whether the thread wrote to the session since the last wake.
  has_written: 0 | 1;
}

export interface CodingTables {
  coding_service: ServiceRow;
  coding_sessions: SessionRow;
  coding_history: HistoryRow;
  coding_messages: MessageRow;
  coding_questions: QuestionRow;
  coding_rounds: RoundsRow;
}

export interface CodingScope {
  readonly name: 'coding';
  readonly tables: CodingTables;
  readonly subjects: 'coding.session' | 'coding.service';
}
