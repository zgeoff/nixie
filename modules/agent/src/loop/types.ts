import type { Feature, Operation, SubjectRef, WiredRead } from '@heynixie/kernel';
import type {
  AgentRuntime,
  ContextSource,
  FailureKind,
  ModelProvider,
  Thread,
  ThreadPool,
  ToolOutcome,
  ToolSurfaceFor,
  TurnOutcome,
} from '../types.ts';
import type { ClearReason, LoopTables, RenewalReason } from './state/types.ts';

export interface LoopScope {
  readonly name: 'agent';
  readonly tables: LoopTables;
  readonly subjects: 'agent.thread';
}

// What became of one tool use: the surface's result kind, or unknown when a restart cut the use
// before its result was recorded.
export type CallOutcome = ToolOutcome['kind'] | 'unknown';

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

  // The turn waits to try its model again. Only a thread of the agent service tells of it.
  | ({
      readonly kind: 'retry-wait';
      readonly threadID: string;
      readonly turnID: string;
    } & ModelRetry)
  | { readonly kind: 'retry-wait-ended'; readonly threadID: string; readonly turnID: string };

// Why a turn waits to try its model again, and when it does.
export interface ModelRetry {
  readonly reason: FailureKind;
  readonly nextAtMs: number;
}

export type WriteUpdate = (update: LoopUpdate) => void;

export interface LoopSettings {
  // How often a worker looks for work when no commit and no due time woke it first.
  readonly everyMs: number;

  // The wait after failed work, and before another look at a turn that neither a commit nor a
  // time may let go on, such as one whose thread has no model.
  readonly backOffMs: number;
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

  // How many failed or interrupted requests in a row end the turn as failed. A thread that keeps
  // retrying counts only the interrupted ones and those its sandbox failed.
  readonly unansweredLimit: number;

  // The wait before a retry. A thread that keeps retrying doubles it for each failure in a row, up to
  // the longest wait.
  readonly retryDelayMs: number;
  readonly maxRetryDelayMs: number;
}

// The model one thread's requests go to, with the context window the loop compacts by.
export interface LoopModel {
  readonly provider: ModelProvider;
  readonly contextWindow: number;

  // Asked in the transaction that records a request's start; false sends nothing and leaves the
  // step to a later round, so a request never goes to a model replaced since modelFor read it.
  readonly isCurrent?: (wired: WiredRead) => Promise<boolean>;
}

// Read before each step of an open turn, outside any transaction. null leaves the turn waiting
// for a later round, such as until the owner sets up a model for the thread's role.
export type ModelFor = (thread: Thread) => Promise<LoopModel | null>;

// One provider for every thread, compacted by the settings' context window, or a model per thread.
export type ModelLoopOptions = LoopWiring &
  (
    | { readonly provider: ModelProvider; readonly modelFor?: never }
    | { readonly modelFor: ModelFor; readonly provider?: never }
  );

interface LoopWiring {
  readonly threads: readonly Thread[];
  readonly pools?: readonly ThreadPool[];

  // Builds each thread's tools from its capability; the instruction gate runs inside it.
  readonly tools: ToolSurfaceFor;
  readonly system: string;
  readonly context?: readonly ContextSource[];

  // The owner's IANA zone, such as Australia/Sydney, in which each message's time reaches the model.
  readonly timeZone: string;

  // The name the owner's messages show as their sender.
  readonly ownerName: string;
  readonly onUpdate?: WriteUpdate;
  readonly settings?: Partial<LoopSettings>;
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
};

export interface ModelLoop {
  readonly feature: Feature<LoopScope, LoopOperations>;

  // What tasks and the distribution ask of the loop, each in the caller's transaction.
  readonly runtime: AgentRuntime;
}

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

export interface CompactedClear {
  readonly turnID: string | null;
  readonly requestID: string | null;
}

export interface RenewedClear {
  readonly reason: RenewalReason;
  readonly afterMessageID: string | null;
  readonly sources: readonly SubjectRef[];
}

export interface CompactedPayload {
  readonly summary: string;
}
