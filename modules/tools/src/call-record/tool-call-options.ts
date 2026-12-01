import type { BudgetsContext } from '@heynixie/budgets';
import type { Definitions, Log } from '@heynixie/log/records';
import type { DecisionPoint } from '@heynixie/policy/rules';
import type { ProposalConfig } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import type { ToolGroupContext } from '../deferral/types';
import type { SkillShowing } from '../skill-showing/types';
import type { ActionQueue, ToolRegistry, ToolRun } from '../types';

export interface WrittenAsk {
  readonly thread: string;
  readonly shortID: string;
}

export interface ToolCallOptions {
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

  // Runs in the transaction that writes a new ask, and throws when the run's step no longer holds
  // its lease, so no ask opens after the stop that withdrew the task's asks. Absent, no step is
  // checked.
  readonly requireStepHeld?: (tx: Transaction<unknown>, run: ToolRun) => Promise<void>;

  // what a paid tool charges; a deployment with a paid tool sets it
  readonly budgets?: BudgetsContext;

  // the values nixie holds as its own, read when each result settles, so no result reaches the
  // model or the log with one of them in it
  readonly readOwnValues?: () => readonly string[];

  // The names of the tools that no step lists for now, such as a connector's tools whose scope the
  // owner left out. Each list and each call reads it again, so a conversation follows a consent
  // that changes it.
  readonly readHeldBackTools?: () => Promise<readonly string[]>;

  // What the search hint of a deferred tool says. Without it, a tool has no hint.
  readonly toolGroups?: ToolGroupContext;

  // The connections that are not forgotten. A run lists no tool whose pins all name other
  // connections. Without it, a pin never hides a tool.
  readonly readLiveConnections?: () => Promise<readonly ConnectionChoice[]>;

  // The skills the run holds whose tools list names the call's tool and that the call's context
  // has not been shown at their pinned version, or null when there are none. Without it, no call
  // shows a skill.
  readonly readSkillsToShow?: (tool: string, run: ToolRun) => Promise<SkillShowing | null>;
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
