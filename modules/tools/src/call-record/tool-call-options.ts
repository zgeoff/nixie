import type { BudgetsContext } from '@heynixie/budgets';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import type { DecisionPoint } from '@heynixie/policy/rules';
import type { ProposalConfig } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import type { ToolGroupContext } from '../deferral/types';
import type { CoveringSkill, SkillSighting } from '../skill-gate/types';
import type { ActionQueue, ToolRegistry, ToolRun } from '../types';
import type { KeyedResult } from './types';

export interface WrittenAsk {
  readonly thread: string;
  readonly shortID: string;
}

export interface ToolCallOptions {
  readonly skillsSeen?: readonly SkillSighting[];
  readonly readCoveringSkills?: (
    run: ToolRun,
    tool: string,
    seen: ReadonlySet<string>,
  ) => Promise<readonly CoveringSkill[]>;

  readonly registry: ToolRegistry;
  readonly decide: DecisionPoint;

  // a decision point that runs past this denies the call; 30 seconds when absent
  readonly decisionDeadlineMs?: number;

  readonly log: Log;

  readonly definitions: () => Definitions;
  readonly queue: ActionQueue;

  readonly queuedWaitMs: number;
  readonly proposalConfig?: ProposalConfig | undefined;

  readonly retry?: ToolRetryOptions;

  // Test build only: runs after the transaction that wrote a call's new ask commits, so a crash test
  // can hold the process there. The release build never sets it.
  readonly afterProposalCommit?: (ask: WrittenAsk) => Promise<void>;

  // Throws when the run's step no longer holds its lease. It runs in the transaction of a new ask,
  // and for a call with a call key first in each transaction that writes the call or its result.
  // Absent, no step is checked, and a call with a call key is refused before it writes anything.
  readonly requireStepHeld?: (tx: Transaction<unknown>, run: ToolRun) => Promise<void>;

  // Runs for a call with a call key in each transaction that writes its result, after the result,
  // so what it writes commits or rolls back with the result. It gets the result as the record holds
  // it.
  readonly writeBesideResult?: (
    tx: WriteTransaction,
    callKey: string,
    written: KeyedResult,
  ) => Promise<void>;

  // what a paid tool charges; a deployment with a paid tool sets it
  readonly budgets?: BudgetsContext;

  // the values that no result may carry to the model or the log, such as the values nixie holds as
  // its own and the secrets of the vault, each with the marker that stands where it was cut. They
  // are read when each result settles, and a text value shorter than `minChars` is never matched.
  readonly guarded?: {
    readonly readValues: () => Promise<readonly GuardedValue[]>;
    readonly minChars: number;
  };

  // What the connections allow, read once for each list and each call, so a conversation follows a
  // consent that changes it. Without it, no tool is held back and a pin never hides a tool.
  readonly readConnectionScope?: () => Promise<ConnectionScope>;

  // What the search hint of a deferred tool says. Without it, a tool has no hint.
  readonly toolGroups?: ToolGroupContext;
}

export interface ConnectionScope {
  // The names of the tools that no step lists for now, such as a connector's tools whose scope the
  // owner left out.
  readonly heldBack: readonly string[];

  // The connections that are not forgotten. A run lists no tool whose pins all name other
  // connections.
  readonly connections: readonly ConnectionChoice[];
}

// How a direct call of a tool that reaches a provider tries again. A call that fails in a way that
// can clear tries again inside one time budget that covers every attempt and every wait.
export interface ToolRetryOptions {
  // 3 when absent
  readonly maxAttempts?: number;

  // 15 seconds when absent
  readonly budgetMs?: number;

  // the most characters of the provider's message that reach the model; 1,000 when absent
  readonly detailChars?: number;

  // a number from 0 up to 1 that spreads each backoff; Math.random when absent
  readonly random?: () => number;
}

export interface ConnectionChoice {
  // the short ID
  readonly connection: string;

  readonly label: string;
  readonly account: string;
}
