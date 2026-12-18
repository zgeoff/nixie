import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { ReadTransaction, SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { HoldChange } from '../holds/write-hold.ts';
import type { WiredRegistry } from '../host/create-wired-registry.ts';
import type { FeatureTxScope, ForgetRequest, KernelContext, KernelParts } from '../kernel-parts.ts';
import type { Actor, CauseStopped, ForgetResult, Hold, Presence } from '../types.ts';

export interface ActRequest {
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];
  readonly operation: string;

  // False for an operation that has gone: a repeat still gets what the first became, and nothing new
  // begins.
  readonly isOffered: boolean;
  readonly input: unknown;
  readonly inspection: boolean;
  readonly presence: Presence | null;

  // The caller's key for this action, or null when it gave none.
  readonly once: string | null;
  readonly waitForOutcomeMs: number | null;
  readonly signal: AbortSignal | null;
}

export interface ActionsEnv {
  readonly owners: ReadonlyMap<string, FeatureTxScope['owner']>;
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly wired: WiredRegistry;
  readonly fingerprint: (purpose: string, bytes: Uint8Array) => Uint8Array;
  readonly forget: (tx: WriteTransaction, request: ForgetRequest) => Promise<ForgetResult>;
  readonly readOpenQuestionCount: (tx: ReadTransaction, cause: SubjectRef) => Promise<number>;
  readonly stopCause: (tx: WriteTransaction, request: StopRequest) => Promise<CauseStopped>;
  readonly withdrawQuestions: (tx: WriteTransaction, request: WithdrawRequest) => Promise<number>;
  readonly writeHold: (tx: WriteTransaction, request: HoldRequest) => Promise<void>;
  readonly readHolds: (
    tx: ReadTransaction,
    subjects: readonly SubjectRef[],
  ) => Promise<readonly Hold[]>;
}

interface WithdrawRequest {
  readonly subject: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;
}

interface HoldRequest {
  readonly change: HoldChange;
  readonly actorID: string;
  readonly atMs: number;
}

interface StopRequest {
  readonly cause: SubjectRef;
  readonly actorID: string;
  readonly atMs: number;
}

// A step of a commit that runs code outside the kernel. A write that waited outside the database
// runs once more, skipping the step that waited.
export type WaitStage = 'impact' | 'policy' | 'apply';

export interface WaitMarks {
  // The step running now. It stops changing once the transaction is abandoned.
  current: WaitStage | null;
  readonly waited: WaitStage | null;
  readonly signal: AbortSignal;
}

export interface ActDeps {
  readonly context: KernelContext;
  readonly parts: KernelParts;
  readonly env: ActionsEnv;
}
