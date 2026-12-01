import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Log } from '@heynixie/log/records';
import type { ProposalConfig, ProposalContext, ProposalOutcome } from '@heynixie/proposals';
import type { promptsOverrideProposedCodec } from './override/prompts-override-proposed-codec';

interface PromptOwner {
  readonly name: string;
}

export interface DeferredToolGroup {
  readonly id: string;

  // what the group is for, which follows the group's ID
  readonly text: string;
}

export interface PromptContexts {
  // the memory checker eval alone passes a null name
  readonly 'content-checker': { readonly owner: { readonly name: string | null } };
  readonly 'retirement-checker': Readonly<Record<string, never>>;
  readonly session: {
    readonly persona: string;
    readonly skillCatalog: string | null;
    readonly owner: PromptOwner;

    // The tools the turn loads with a search, by group; absent when the turn loads every tool in
    // full.
    readonly deferredTools?: readonly DeferredToolGroup[];

    // false for a session that holds no tool to start a task, such as a call
    readonly canStartTask?: boolean;
  };
  readonly compaction: {
    readonly owner: PromptOwner;
    readonly summary: { readonly words: number };
  };
  readonly task: {
    readonly persona: string;
    readonly skillCatalog: string | null;
    readonly owner: PromptOwner;
    readonly task: {
      readonly name: string;
      readonly brief: string;

      // ' Your report goes to {label}.', or '' when the task run reports to no one
      readonly reportTargetSentence: string;
    };
  };
}

export type PromptID = keyof PromptContexts;

interface PromptPart<Context> {
  readonly text: string;

  readonly isShown?: (context: Context) => boolean;
}

export interface PromptEntry<Context> {
  readonly paths: readonly string[];

  readonly buildValues: (context: Context) => Readonly<Record<string, string>>;

  readonly parts: Readonly<Record<string, PromptPart<Context>>>;

  readonly template: string;
}

export type PromptValues<Paths extends readonly string[]> = Readonly<Record<Paths[number], string>>;

export interface PromptOverride {
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string | null;
}

export type PromptOverrides = Readonly<Partial<Record<PromptID, PromptOverride>>>;

export interface PromptsInForce {
  readonly snapshotHash: string;
  readonly personaVersion: string;
  readonly prompts: PromptOverrides;
}

export interface PromptPartFile {
  readonly path: string;
  readonly text: string;
}

export interface PromptProposalDraft {
  readonly id: string;
  readonly entry: Readonly<Record<string, string>>;
  readonly files: readonly PromptPartFile[];
}

export interface PromptProposalProblem {
  readonly path: string;
  readonly reason: string;
}

// modules/definitions owns the rules of the definitions parse and imports this module, so the
// server passes its check in.
export type CheckPromptProposal = (draft: PromptProposalDraft) => readonly PromptProposalProblem[];

export interface PromptToolsContext {
  readonly log: Log;
  readonly clock: Pick<Clock, 'now'>;

  // the lapse of each family; the defaults apply when the server sets none
  readonly proposalConfig?: ProposalConfig | undefined;
  readonly readInForce: () => PromptsInForce | null;
  readonly checkProposal: CheckPromptProposal;
}

export interface PromptAnswerContext extends ProposalContext {
  readonly readInForce: () => PromptsInForce | null;
  readonly checkProposal: CheckPromptProposal;

  // wakes the export of the approved override to the definitions repo
  readonly wakeExports?: (() => void) | undefined;
}

type PromptProposal = ReturnType<typeof promptsOverrideProposedCodec.decode>;

export interface PromptProposalState {
  readonly proposal: PromptProposal;
  readonly thread: string | null;
  readonly proposedAt: number;
  readonly outcome: ProposalOutcome | null;
}

export interface PendingPromptProposal {
  readonly proposal: PromptProposal;
  readonly thread: string | null;
  readonly proposedAt: number;
  readonly lapseAt: number;

  readonly isStale: boolean;
  readonly inForce: PromptOverride | null;
}

export type PromptAnswerRefusalCode =
  | 'NOT_FOUND'
  | 'PROPOSAL_CLOSED'
  | 'PROPOSAL_HASH'
  | 'STALE_BASE'
  | 'PROMPT_CHECK';

export interface PromptAnswerRefusal {
  readonly status: 'refused';
  readonly proposalID: string;
  readonly code: PromptAnswerRefusalCode;
  readonly reason: string;

  readonly problems: readonly PromptProposalProblem[];
}

export type PromptProposalAnswerResult =
  | {
      readonly status: 'approved';
      readonly proposalID: string;
      readonly approvalID: string;
      readonly proposalHash: string;
    }
  | { readonly status: 'rejected'; readonly proposalID: string }
  | PromptAnswerRefusal;

export type PromptProposalStep = 'exported';

export interface PromptProposalAnswerEvent {
  readonly proposalID: string;
  readonly promptID: PromptID;
  readonly step: PromptProposalStep;

  readonly isEdited: boolean;

  readonly pullRequestURL: string | null;

  readonly reason: string | null;
}

export type PromptApprovalState = 'current' | 'superseded';

interface PromptApprovalRow {
  readonly approval_id: string;
  readonly proposal_id: string;
  readonly prompt_id: string;
  readonly thread: string | null;
  readonly entry: string;
  readonly files: string;
  readonly state: PromptApprovalState;
  readonly approved_at: number;
  readonly updated_at: number;
}

// Kysely's table map needs an index signature, which an interface lacks, so the tables are mapped
// types.
export type PromptsTables = CheckedTables<Readonly<{ prompt_approvals: PromptApprovalRow }>>;
