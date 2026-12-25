import type { Feature, Operation, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type {
  FailureKind,
  ModelChoice,
  ModelProvider,
  PictureLimit,
  ToolOutcome,
  TurnOutcome,
} from '../types.ts';
import type { ReadResultsInput } from './operations/read-results-input.ts';
import type { ResultPage } from './reads/read-result-page.ts';
import type { TurnsRequest } from './reads/read-turns.ts';
import type { TranscriptRef, TurnView } from './reads/types.ts';
import type { ClearReason, LoopTables } from './state/types.ts';

export type LoopFeature = Feature<LoopScope, LoopOperations>;

export interface LoopScope {
  readonly name: 'agent';
  readonly tables: LoopTables;
  readonly subjects: 'agent.thread' | 'agent.ask';
}

// asking: a request to the model is out. summing-up: one is out for a summary of the transcript. open:
// the turn works otherwise, or a restart cut it and its step runs again. over: it ended by itself.
// interrupted: somebody ended it, and none has opened since.
export type TurnState = 'asking' | 'summing-up' | 'open' | 'over' | 'interrupted';

// What became of one tool use: the surface's result kind, or unknown when a restart cut the use
// before its result was recorded.
export type ToolUseOutcome = ToolOutcome['kind'] | 'unknown';

export type LoopUpdate =
  | { readonly kind: 'turn-started'; readonly threadID: string; readonly turnID: string }
  | {
      readonly kind: 'text-delta';
      readonly threadID: string;
      readonly turnID: string;
      readonly text: string;
    }
  | {
      readonly kind: 'call';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;
    }
  | {
      readonly kind: 'call-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;

      // unknown when a cut left the use with no result, so it may or may not have run.
      readonly outcome: ToolOutcome['kind'] | 'unknown';
    }
  | {
      readonly kind: 'turn-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly outcome: TurnOutcome;
    }

  // The turn waits to try its model again.
  | ({
      readonly kind: 'retry-wait';
      readonly threadID: string;
      readonly turnID: string;
    } & ModelRetry)

  // The turn waits for what its model needs, and sends nothing until then.
  | {
      readonly kind: 'model-wait';
      readonly threadID: string;
      readonly turnID: string;
      readonly waitsFor: ModelWait;
    }

  // Ends either wait.
  | { readonly kind: 'retry-wait-ended'; readonly threadID: string; readonly turnID: string };

// Why a turn can't reach its model yet. text says so, in words for the user. sandbox-host is the host of
// the sandbox that its requests run in, which isn't ready.
export type ModelWait =
  | { readonly kind: 'sandbox-host' }

  // No model is chosen, or its provider can't be used now. provider is null when none is chosen.
  | { readonly kind: 'model'; readonly provider: string | null; readonly text: string }

  // The rules refuse the place the model is at.
  | { readonly kind: 'place'; readonly origin: string; readonly text: string };

// Why a turn waits to try its model again, and when it does.
export interface ModelRetry {
  readonly reason: FailureKind;
  readonly nextAtMs: number;
}

export type WriteUpdate = (update: LoopUpdate) => void;

export interface LoopSettings {
  // The shortest and the longest wait before another look at a turn that neither a commit nor a time
  // may let go on, such as one whose thread has no model.
  readonly minRecheckMs: number;
  readonly maxRecheckMs: number;
  readonly contextWindow: number;

  // The share of the context window at which a turn start compacts the transcript.
  readonly compactionThreshold: number;

  // The share at which the model is told, once per transcript, that compaction is near.
  readonly headsUp: number;

  // The summary's token target, and how many tokens of recent exchanges follow it word for word.
  readonly summaryTokens: number;
  readonly recentTokens: number;

  // How many tokens of the recent messages a rebuilt transcript opens with, such as after a forget.
  readonly rebuildTokens: number;
  readonly maxRequestsPerTurn: number;

  // How many failed or interrupted requests in a row end the turn as failed. A thread that is there
  // for good counts only the interrupted ones and those its sandbox failed. The health check tells of
  // the conversation's failed requests from the same number on.
  readonly unansweredLimit: number;

  // The wait before a retry. A thread that is there for good doubles it for each failure in a row, up
  // to the longest wait.
  readonly retryDelayMs: number;
  readonly maxRetryDelayMs: number;

  // A request ends as failed once its model has sent nothing for this long.
  readonly silentAfterMs: number;
}

// What a deployment may set of how a turn works.
export type LoopOptions = Partial<
  Pick<
    LoopSettings,
    | 'compactionThreshold'
    | 'headsUp'
    | 'summaryTokens'
    | 'recentTokens'
    | 'maxRequestsPerTurn'
    | 'unansweredLimit'
  >
>;

// The way to the model for one request. Closing it cuts off whatever the request still has out.
interface OpenedProvider {
  readonly kind: 'open';
  readonly provider: ModelProvider;
  readonly close: () => void;
}

// A request as the record of its start names it, with what its body quotes.
export interface LoopRequest {
  readonly requestID: string;
  readonly sources: readonly SubjectRef[];
}

// The model one thread's requests go to, with the context window the loop compacts by.
export interface LoopModel {
  readonly kind: 'ready';

  // Asks the rules about the place the model is at, as each request begins. refused leaves the turn
  // waiting, and a later step asks again.
  readonly openProvider: (
    signal: AbortSignal,

    // The request that is going out, once its start is recorded.
    readRequest: () => LoopRequest,
  ) => Promise<OpenedProvider | { readonly kind: 'refused'; readonly wait: ModelWait }>;

  // The user's choice, which the turn keeps with each request.
  readonly choice: ModelChoice;

  // The provider's ID. Another one opens a new transcript, even for a model of the same name.
  readonly provider: string;

  // The model's name, which the model reads as its transcript opens. Another name opens a new transcript.
  readonly model: string;
  readonly contextWindow: number;

  // Whether it takes a tool after the first request of a transcript.
  readonly canLoadTools: boolean;

  // The log's place of the provider's last connect. A key refused before it holds no request back. Left
  // out for a provider that nobody connected.
  readonly connectedSeq?: number;

  // The pictures that one request carries. Left out, 100 and 24 MiB. null: the model sees none.
  readonly pictures?: PictureLimit | null;
}

export interface InterruptInput {
  readonly threadID: string;
}

export type Interrupted = { readonly kind: 'interrupted' } | { readonly kind: 'idle' };

export interface TranscriptInput {
  readonly threadID: string;
  readonly limit?: number | undefined;
}

// One transcript record as the owner inspects it. text is null once erased, or private.
export interface TranscriptEntry {
  readonly eventID: string;
  readonly atMs: number;
  readonly kind: string;
  readonly turnID: string | null;
  readonly detail: Readonly<Record<string, unknown>>;
  readonly text: string | null;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type LoopOperations = {
  readonly 'agent.interrupt': Operation<LoopScope, InterruptInput, Interrupted>;
  readonly 'agent.transcript': Operation<LoopScope, TranscriptInput, readonly TranscriptEntry[]>;
  readonly 'agent.turns': Operation<LoopScope, TurnsRequest, readonly TurnView[]>;
  readonly 'agent.read-results': Operation<
    LoopScope,
    ReadResultsInput,
    ResultPage,
    ReadResultsRefusal
  >;
};

// Import surface: an importer appends these through the event log, subject
// { type: 'agent.thread', id: threadID }, and the projection builds the rows a live install would.
export interface CursorClear {
  readonly messageID: string;
}

// Marks a thread for renewal, so its next request opens with its recent messages read again, or for a
// fresh start, which opens with none.
export interface ClearedClear {
  readonly reason: ClearReason;
}

interface ReadResultsRefusal {
  readonly kind: 'no-thread' | 'unknown-result' | 'inside-character' | 'past-end';
}

export interface CompactedClear {
  readonly turnID: string | null;
  readonly requestID: string | null;

  // null shows the summary's time in the zone that each transcript opened in.
  readonly zone: string | null;
}

export interface CompactedPayload {
  readonly summary: string;
}

// A thread began another transcript, or lost the one it had.
export interface OpenedTranscript {
  readonly feature: string;
  readonly threadID: string;

  // null once the thread's transcript was erased.
  readonly opened: TranscriptRef | null;

  // The transcript it takes the place of, or null for a thread's first.
  readonly endedID: string | null;
}

// Transactions of the host's own, one for each call, for a hook that runs outside any.
export interface HookTransactions {
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (wired: WiredTx) => Promise<T>) => Promise<T>;
}

// A request as it is about to leave, for whoever keeps a copy.
export interface SentCopy {
  readonly feature: string;

  // A forget of the thread's words removes the copy too.
  readonly threadID: string;
  readonly requestID: string;
  readonly url: string;
  readonly body: Uint8Array;

  // What the body quotes. A kept copy names each under copies, so a forget of any of them finds it.
  readonly sources: readonly SubjectRef[];
}
