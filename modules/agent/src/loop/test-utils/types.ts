import type { Feature, JsonObject, Log, Service, SubjectRef } from '@heynixie/kernel';
import type { MessageReader } from '../../surfaces/types.ts';
import type {
  Changed,
  ContextSource,
  IdleWake,
  ModelProvider,
  PictureLimit,
  PricedRequest,
  RequestVerdict,
  ThreadMessage,
} from '../../types.ts';
import type { LOOP_KINDS } from '../constants.ts';
import type { AgentService, ModelReply, ModelRequestEnd } from '../service/types.ts';
import type { Outage, TurnAudience } from '../turn/types.ts';
import type {
  HookTransactions,
  LiveToolResults,
  LoopOptions,
  ModelWait,
  OpenedTranscript,
  SentCopy,
} from '../types.ts';
import type { FakeFile } from './build-fake-files.ts';
import type { ScriptedTool } from './build-scripted-surface.ts';
import type { FakeGuests } from './create-fake-guests.ts';

// What a start of the garden may change from the one before it.
export interface GardenStart {
  readonly persona: string;

  // What the prompt says after the persona, or empty for nothing.
  readonly systemRest: string;
  readonly promptVersion?: number;
  readonly appVersion: string;
  readonly outage: Outage | null;

  // Whether the garden has the operation that plants, beside the one that digs.
  readonly hasPlanting: boolean;

  // What the surface adds to the name of each bed, as one that reads an input another way does.
  readonly bedSuffix: string;
}

export interface GardenOptions extends Partial<GardenStart> {
  readonly log?: Log;
  readonly contextWindow?: number;

  // The pictures one request to the model carries, and the fewer that the garden's threads take.
  readonly pictures?: PictureLimit | null;
  readonly threadPictures?: PictureLimit;
  readonly slots?: number;
  readonly wakeLimit?: number;
  readonly readAudience?: (inboxID: string) => readonly string[];

  // The other agents of each thread, as readAudience is read. None are named without it.
  readonly readOtherAgents?: () => NonNullable<TurnAudience['otherAgents']>;
  readonly onReply?: (reply: ModelReply) => void;
  readonly silentAfterMs?: number;
  readonly loop?: LoopOptions;

  // Hears each request's end as whoever prices it does, beside the garden's own list of them.
  readonly onRequestPriced?: (end: PricedRequest) => void;
  readonly idleWake?: IdleWake;

  // The garden's threads go on while nixie is held. Left out, they wait.
  readonly runsWhileHeld?: true;

  // Whether the garden has the operation that orders seeds from outside nixie.
  readonly hasOrdering?: boolean;
  readonly readContext?: () => readonly ContextSource[];
  readonly onRequestEnded?: (end: ModelRequestEnd) => RequestVerdict;

  // Answers the requests in place of the script.
  readonly provider?: ModelProvider;

  // A nixie that runs no model, whatever the garden's is.
  readonly runsNoModel?: true;

  // The sandboxes that the requests run in. Left out, they run in none.
  readonly guests?: FakeGuests;

  // Tools that answer from the script and never act, beside the garden's own.
  readonly tools?: readonly ScriptedTool[];

  // Whether each request sends its own bytes, as a harness that calls a provider does.
  readonly sendsBytes?: boolean;

  // How many of the garden's own questions run at once.
  readonly asksAtOnce?: number;

  // A secret that nixie knows.
  readonly secret?: string;
  readonly onTranscriptOpened?: (opened: OpenedTranscript) => void;
  readonly onRequestSent?: (sent: SentCopy, transactions: HookTransactions) => void | Promise<void>;
  readonly buildFeatures?: (agent: AgentService) => {
    readonly features: readonly Feature[];
    readonly services: readonly Service[];
    readonly operations?: readonly string[];
    readonly liveToolResults?: LiveToolResults;
  };
  readonly renderCompaction?: (threadID: string, words: number) => string;

  // The operations the user is asked about first.
  readonly asks?: readonly string[];
}

export interface GardenRecord {
  readonly kind: (typeof LOOP_KINDS)[keyof typeof LOOP_KINDS];
  readonly clear: JsonObject;
  readonly payload: JsonObject;

  readonly quotes?: readonly SubjectRef[];
}

// Code that runs at a point of a step, such as one that crashes the host there.
export interface GardenHooks {
  // As a step reads a message, before it keeps the turn that the message opens.
  reading?: (reader: MessageReader) => Promise<void>;

  // Before the use of a tool begins its action, and after the action is over.
  asking?: () => Promise<void>;
  acted?: (actionID: string) => Promise<void>;
  looking?: (signal: AbortSignal) => Promise<void>;
  digging?: (signal: AbortSignal) => Promise<void>;

  // As the model of an open turn is read.
  choosing?: () => Promise<void>;
  replied?: () => Promise<void>;

  // What each dig copies words from, as the sources of its result.
  quotes?: readonly SubjectRef[];

  // What each message from the garden itself says that a late action changed.
  changed?: Changed;

  // The items each message from the garden itself shows.
  shownItems?: readonly string[];

  // The files of the garden, by ID.
  readonly files: Map<string, FakeFile>;

  // What comes with a message, by the message's words.
  readonly attached: Map<string, Pick<ThreadMessage, 'files' | 'pictures' | 'pasted'>>;

  // The type that each message from the garden itself reads as, which is message when left out.
  messageType?: string;

  // The garden's prompt from now on, in place of the one the host started with.
  persona?: string;
}

// The model that each step finds.
export interface GardenModel {
  isSet: boolean;
  name: string;

  // What each turn waits for in place of a model, or null.
  waitsFor: ModelWait | null;
  contextWindow: number;

  // Whether it takes a tool after a transcript's first request.
  canLoadTools: boolean;

  // The ID of the provider the model is at.
  provider: string;

  // The providers that refused their key. A turn waits for one, whatever is chosen, until the garden
  // connects it.
  readonly refused: Set<string>;

  // The log's place of the last connect of each provider that the test connected.
  readonly connectedSeqs: Map<string, number>;

  // Whether the rules let a request go to the greenhouse. They allow every other provider.
  isAllowed: boolean;
}
