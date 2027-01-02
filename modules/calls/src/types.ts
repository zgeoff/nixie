import type {
  Asks,
  LiveToolResults,
  ToolListOptions,
  ToolStep,
  ToolSurface,
} from '@heynixie/agent';
import type {
  ActionID,
  ActionOrigin,
  Actor,
  Clock,
  EventID,
  FeatureNetwork,
  JsonObject,
  Log,
  SubjectRef,
  WiredPort,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { Settings, SettingsTables } from '@heynixie/settings';
import type { Message, OwnThreads, Threads } from '@heynixie/threads';
import type { Browsers } from './browser/create-browsers.ts';
import type { CALL_ENDS } from './constants.ts';
import type { CALL_MESSAGE_TYPES } from './messages/call-message-types.ts';

// ---------------------------------------------------------------------------------------------
// The speech service. Its adapter imports nothing from here: its type fits by shape.

interface SpeechTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
}

export interface Opening {
  readonly model: string;
  readonly instructions: string;
  readonly voice: string;

  // They can't change once the session is open.
  readonly tools: readonly SpeechTool[];

  // Ends the opening, and the session after it.
  readonly signal: AbortSignal;
}

export interface SpeechContext {
  readonly connect: FeatureNetwork['connect'];

  // To ask the service about the key, since a socket that fails to open doesn't say why.
  readonly fetch: FeatureNetwork['fetch'];
}

export interface ToolRequest {
  readonly id: string;
  readonly name: string;

  // The JSON as the service sent it.
  readonly input: string;
}

export interface ToolText {
  readonly id: string;
  readonly text: string;
}

export type SpeechEvent =
  | { readonly kind: 'sound'; readonly bytes: Uint8Array }

  // For the browser's playback.
  | { readonly kind: 'signal'; readonly text: string }

  // The user began to speak, which their words follow.
  | { readonly kind: 'started' }
  | { readonly kind: 'heard'; readonly text: string }
  | { readonly kind: 'spoke'; readonly text: string; readonly isCutShort: boolean }
  | { readonly kind: 'asks'; readonly id: string; readonly requests: readonly ToolRequest[] }

  // The reply has played to its end.
  | { readonly kind: 'quiet' };

export interface SpeechSession extends AsyncDisposable {
  // Ends when the service drops the session.
  readonly events: AsyncIterable<SpeechEvent>;

  // The sound of the microphone.
  readonly hear: (sound: Uint8Array) => void;

  // What the browser said of its playback.
  readonly noteBrowser: (signal: string) => void;
  readonly say: (text: string, how: 'aloud' | 'background') => void;

  // Resolves once the service has taken the results.
  readonly giveResults: (requestID: string, results: readonly ToolText[]) => Promise<void>;
}

export type Opened =
  | { readonly kind: 'opened'; readonly session: SpeechSession }

  // The service takes no request with this key, so nothing is gained by another try.
  | { readonly kind: 'key-refused' };

export interface Speaker {
  // What the page and a card call it.
  readonly name: string;

  // Who runs the service, which the page names as who receives what a call sends.
  readonly company: string;
  readonly origin: string;

  // No price, so the cost of a call is unknown until the user sets what a minute costs.
  readonly defaults: { readonly model: string };

  // The first is the default.
  readonly voices: readonly string[];
}

interface Decision {
  readonly id: ActionID;
  readonly actor: Actor;
}

interface SpeechSelection {
  readonly connectionID?: string;
  readonly grantID?: string;
  readonly model: string;
}

interface SpeechAccess {
  readonly label: string;
  readonly provider: string;
  readonly origin: string | null;
  readonly uses: readonly SubjectRef[];
  readonly disclosure: string;
  readonly basis: string;
  readonly speaker: Speaker;
}

export interface SpeechAccount {
  readonly connectionID: string;
  readonly grantID: string;
  readonly provider: string;
  readonly label: string;
  readonly origin: string;
  readonly actionID: ActionID;
  readonly uses: readonly SubjectRef[];
  readonly revision: number;
  readonly refused: WiredPort<[], void>;
  readonly accepted?: WiredPort<[], void>;

  // Gives up by itself when the service isn't ready in time. It throws for a try that may work later.
  readonly open: (opening: Opening, context: SpeechContext) => Promise<Opened>;
}

export interface SpeechService {
  readonly suggestion: Speaker;
  readonly describe: WiredReadPort<[connectionID: string], SpeechAccess>;
  readonly allow: WiredPort<
    [connectionID: string, action: Decision],
    'missing' | 'unsupported' | null
  >;
  readonly resolve: WiredReadPort<
    [selection: SpeechSelection],
    SpeechAccount | { readonly kind: string; readonly message: string } | null
  >;
  readonly quote: (dollarsPerMinute: number | null) => number | null;
}

// ---------------------------------------------------------------------------------------------
// What the feature needs of others.

interface Charge {
  readonly inference?: {
    readonly connectionID: string;
    readonly provider: string;
    readonly model: string;
    readonly purpose: string;
    readonly priceBasis: string;
  };
  readonly key: string;

  // null when nobody has said what a minute costs.
  readonly dollars: number | null;
}

export interface PaidPort {
  readonly charge: WiredPort<[charge: Charge], void>;
}

export interface CallsOptions {
  readonly speech: SpeechService;
  readonly clock: Clock;
  readonly log: Log;

  // The subject types that name a thread a call can belong to, and an agent.
  readonly threadSubjectType: `${string}.${string}`;
  readonly agentSubjectType: `${string}.${string}`;

  // The thread and the agent that a new call belongs to: one that the user starts, which names its
  // thread, and a ring, which takes both from the inbox that asks.
  readonly resolveCallParent: WiredReadPort<[ask: CallParentAsk], CallParent>;
  readonly resolveRingParent: WiredReadPort<[action: Pick<ActionOrigin, 'cause'>], RingParent>;

  // The path of nixie that shows a thread.
  readonly linkThread: (threadID: string) => string;

  // Posts one entry about a call to its thread, once for each key, and wakes only the inboxes named.
  readonly postReport: WiredPort<[report: CallReport], void>;

  // The short ID that the assistant's tools take, or null when the subject has none.
  readonly readShortID: WiredReadPort<[subject: SubjectRef], string | null>;

  // What the assistant's texts call the user.
  readonly ownerName: string;
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;

  // The assistant's own tools, with a fixed list for a model whose list can't change.
  readonly openTools: (step: ToolStep, options?: ToolListOptions) => ToolSurface;

  readonly liveToolResults?: {
    readonly binding: LiveToolResults;
    readonly scrubText: (text: string) => string;
  };

  // A message in the words that any thread gets, or null when nothing is left to read.
  readonly wordLateResult: (
    wired: WiredRead,
    message: Message,
    threadID: string,
  ) => Promise<string | null>;
  readonly renderInstructions: (
    wired: WiredRead,
    actorID: string,
    tools: readonly SpeechTool[],
  ) => Promise<string>;
  readonly readOpening: WiredReadPort<
    [
      query: {
        // The thread that the call belongs to, whose chat it opens with.
        readonly parentThreadID: string;
        readonly actorID: string;
        readonly limit: number;

        // The tools that the session opens with.
        readonly tools: readonly SpeechTool[];
      },
    ],
    CallOpening
  >;

  // The session that asks, from the cause of its action.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;
  readonly isSessionOpen: WiredReadPort<[sessionID: string], boolean>;

  // How many browsers a ring can reach.
  readonly countRingable: WiredReadPort<[], number>;
  readonly ring: WiredPort<
    [ring: { readonly link: string; readonly endsAtMs: number; readonly cause: SubjectRef }],
    void
  >;

  // When the quiet hours end, or null outside them.
  readonly readQuietEndMs: WiredReadPort<[], number | null>;
  readonly paid: PaidPort;

  // Runs once for each call, in the commit that ends it.
  readonly onCallEnd: WiredPort<[callID: string], void>;
}

// A call the user starts names its thread, and its agent when several are there.
interface CallParentAsk {
  readonly threadID: string;
  readonly agentID?: string;
}

interface NamedAgent {
  readonly agentID: string;
  readonly name: string;
}

export interface FoundParent {
  readonly kind: 'found';
  readonly threadID: string;
  readonly agentID: string;

  // The agent's inbox in the thread, which hears what comes of the call.
  readonly agentInboxID: string;
}

// Each other kind says why no call can belong to what was asked for.
export type CallParent =
  | FoundParent
  | { readonly kind: 'unknown-thread' }
  | { readonly kind: 'no-agent' }
  | { readonly kind: 'choose-agent'; readonly agents: readonly NamedAgent[] }
  | { readonly kind: 'unknown-agent'; readonly agents: readonly NamedAgent[] };

export type RingParent =
  | FoundParent
  | { readonly kind: 'no-agent' }
  | { readonly kind: 'no-thread' };

interface CallReport {
  readonly key: string;
  readonly threadID: string;
  readonly text: string;
  readonly about: SubjectRef;
  readonly wakeInboxIDs: readonly string[];
}

interface CallOpening {
  // Goes at the end of the speech model's instructions, or null when nothing does.
  readonly addedInstructions: string | null;
  readonly chat: readonly ChatLine[];
}

export type ChatLine =
  | { readonly who: 'user' | 'assistant'; readonly text: string }
  | {
      readonly who: 'others';
      readonly text: string;
      readonly sentBy: { readonly agentID: string; readonly thread?: string };
    };

// ---------------------------------------------------------------------------------------------
// The calls.

export type CallEnd = (typeof CALL_ENDS)[number];

type CallState = 'ringing' | 'connecting' | 'live' | 'ended';

export interface CallRow {
  call_id: string;
  thread_id: string;
  state: CallState;
  opened_event_id: string;
  opened_seq: number;
  opened_at_ms: number;
  started_by: 'you' | 'nixie';

  // The thread that rang, or null for a call the user started.
  rung_by: string | null;

  // The thread that the call belongs to, and the agent on it with its inbox there. The agent is null
  // for a call from before calls kept it.
  parent_thread_id: string;
  agent_id: string | null;
  agent_inbox_id: string;

  // Of the browser that carries the call, or null while it rings.
  session_id: string | null;
  tab_id: string | null;
  connection_id: string | null;
  grant_id: string | null;
  provider: string | null;
  origin: string | null;
  summary_reason: string | null;
  model: string;
  voice: string;

  // null for a call that began with no price set.
  dollars_per_minute: number | null;
  ring_ends_at_ms: number | null;
  live_at_ms: number | null;

  // How many minutes were charged.
  minutes: number;
  ended_at_ms: number | null;
  ended_by: CallEnd | null;
}

interface SpeechRow {
  // Always 1, so there is one row at most.
  id: number;
  subject_id: string;
  key_ref: string;
  action_id: string;
  event_id: string | null;
}

interface ToolUseRow {
  call_id: string;

  // The speech service's own ID of the request.
  tool_use_id: string;

  // The event that keeps what the tool gave back, and its place in the log.
  event_id: EventID;
  seq: number;

  // How the use ended. gated: the tool's instructions came in its place. forgotten: its words went
  // before they were kept, which only events of earlier releases say.
  kind: string;
}

export type CallsTables = SettingsTables<'calls', 'settings'> & {
  readonly calls_calls: CallRow;
  readonly calls_tool_uses: ToolUseRow;
  readonly calls_speech: SpeechRow;
};

export interface CallsScope {
  readonly name: 'calls';
  readonly tables: CallsTables;
  readonly subjects: 'calls.call' | 'calls.speech' | 'calls.settings';
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- settings take a type with an index signature
type CallsValues = {
  readonly connectionID?: string;
  readonly model: string;
  readonly voice: string;

  // null until the user sets what the model costs, and again once they choose another.
  readonly dollarsPerMinute: number | null;
  readonly doNotDisturb: boolean;
  readonly ringSeconds: number;
  readonly reconnectLine: string;
};

export type CallsSettings = Settings<'calls', 'settings', CallsTables, CallsValues>;

// What every part of the feature works with.
export interface CallParts {
  readonly options: CallsOptions;
  readonly settings: CallsSettings;
  readonly threads: OwnThreads;
  readonly messages: Threads<typeof CALL_MESSAGE_TYPES>;
  readonly asks: Asks;
  readonly browsers: Browsers;

  // Aborts as nixie begins to stop, long before a step hears of it.
  readonly stopping: AbortSignal;

  // The calls that the speech model said goodbye on, which end once it has played.
  readonly goodbyes: Set<string>;
  readonly log: Log;
}
