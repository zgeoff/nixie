import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Log } from '@heynixie/log/records';
import type { ProposalContext, ProposalOutcome } from '@heynixie/proposals';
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
  readonly session: {
    readonly canSetReminder?: boolean;
    readonly persona: string;
    readonly skillCatalog: string | null;
    readonly owner: PromptOwner;

    // The tools the turn loads with a search, by group; absent when the turn loads every tool in
    // full.
    readonly deferredTools?: readonly DeferredToolGroup[];

    // A phone call shares the session template but has its own instructions and no task starter.
    readonly isCall?: boolean;
  };
  readonly compaction: {
    readonly owner: PromptOwner;
    readonly summary: {
      readonly words: number;

      // ' The newest exchanges of this session follow the summary word for word.', or '' when the
      // next session opens with none
      readonly recentSentence: string;
    };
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

export type PromptTarget = PromptID | 'persona';

interface PromptPart<Context> {
  readonly text: string;
  readonly suffix?: string;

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

export interface PromptSource {
  readonly sharedPaths?: readonly string[];
  readonly queued?: boolean;
  readonly approvalID: string | null;
  readonly hash: string | null;
  readonly pullRequest: {
    readonly url: string;
    readonly revision: string;
    readonly number: number;
  } | null;
  readonly override: PromptOverride | undefined;
  readonly persona: string | undefined;
}

export interface PromptToolsContext {
  readonly readSource: (id: PromptTarget) => Promise<PromptSource>;
  readonly log: Log;
  readonly clock: Pick<Clock, 'now'>;

  readonly readInForce: () => (PromptsInForce & { readonly persona: string }) | null;
  readonly checkProposal: CheckPromptProposal;

  // wakes the export of the override to the definitions repo
  readonly wakeExports?: (() => void) | undefined;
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

export type PromptProposalStep = 'exported' | 'export_failed';

export interface PromptProposalAnswerEvent {
  readonly proposalID: string;
  readonly promptID: PromptTarget;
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
