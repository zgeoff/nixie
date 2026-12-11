import type { Clock } from '@heynixie/clock';
import type { ContentSource } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import type { PromptOverrides } from '@heynixie/prompts';
import type { RunCheck } from '@heynixie/sessions/checker-types';
import type { MemoryWriteVerdict } from '@heynixie/tools/definition';
import type { Selectable, Transaction } from 'kysely';
import type { FoldOrderRequest } from '../fold/write-fold-order';
import type {
  RetopicPlan,
  RetopicPlanResult,
  RetopicSource,
  RetopicTarget,
} from '../retopic/types';
import type { RetopicRequest } from '../retopic/write-retopic';
import type {
  Labels,
  MemoryChange,
  MemorySubject,
  NoticeChange,
  ProposalOperationKind,
  ProposalOrigin,
  QuoteEvidence,
  VersionRef,
  WriteInTransaction,
} from '../types';
import type { reviewReasons } from './review-reasons';

export type { ContentGateRequest, ContentGateResult } from './content-gate-request';

export interface GateContext {
  readonly check: RunCheck;
  readonly clock: Pick<Clock, 'now'>;
  readonly defaultZone: string;
  readonly limits: GateLimits;
  readonly ownerName: string;
  readonly ownerPronouns: OwnerPronouns;
  readonly getPromptsInForce: () => PromptsInForce;
}

interface PromptsInForce {
  readonly snapshotHash: string;
  readonly prompts: PromptOverrides;
}

export interface OwnerPronouns {
  readonly they: string;
  readonly their: string;
}

export interface GateLimits {
  readonly evidenceWindow: number;

  // how old a linked message may be and still count as typed evidence of a place
  readonly linkMaxAgeMs: number;

  readonly proposalLapseMs: number;

  readonly proposalCap: number;

  readonly closeMatchScore: number;
}

export interface OwnerMessage {
  readonly sequence: number;
  readonly text: string;
  readonly spans: readonly MessageSpan[];
  readonly sentAt: number;

  readonly timeZone: string | null;
}

export interface MessageSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'typed' | 'pasted' | 'dropped' | 'dictated' | 'unknown';
}

export type ReviewReason = (typeof reviewReasons)[number];

interface WriteCallerFields {
  readonly thread: string;

  // the thread a cited event is read from: ToolRun.logThread
  readonly logThread: string;
  readonly taskID: string;
  readonly runID: string;
  readonly model: string;

  // the step that made the call, which a write that opens or merges a proposal needs to still hold
  // its lease; a call that no step made leaves it out
  readonly stepRunID?: string;

  // the step's own check after its lease, which a step that a forget cut fails: ToolRun.requireUncut
  readonly requireUncut?: (tx: Transaction<unknown>) => Promise<void>;

  // the messages the turn typed places in; a call that no turn made leaves it out
  readonly typedEvidence?: TypedEvidenceFrame;
}

export interface TypedEvidenceFrame {
  readonly turnMessageSequence: number | null;
  readonly onBehalfOf: readonly number[];
}

interface ConversationWriteCaller extends WriteCallerFields {
  readonly origin: 'conversation';
}

interface TaskWriteCaller extends WriteCallerFields {
  readonly origin: 'task';

  // whether the task's definition grants it the assistant's self-note writes
  readonly hasSelfNoteGrant: boolean;

  // whether the tool of this write reaches the task only through the grant, so it writes self-notes
  // alone
  readonly isSelfNoteOnly: boolean;
}

export type WriteCaller = ConversationWriteCaller | TaskWriteCaller;

export interface GatedRememberRequest {
  readonly text: string;
  readonly quote?: string;

  // the whole label set of the write, as the tool merged it
  readonly labels?: Labels;

  readonly eventID?: number;
  readonly target?: VersionRef;

  readonly subject?: MemorySubject;

  readonly until?: number | null;

  readonly image?: ImageRef;
  readonly caller: WriteCaller;

  // what the decision point said; a write with none runs every check
  readonly verdict?: MemoryWriteVerdict;
}

export interface GatedLabelEditRequest {
  // the revision the caller read
  readonly target: VersionRef;

  // the whole label set the approval applies
  readonly labels: Labels;
  readonly caller: WriteCaller;

  // what the decision point said; a write with none runs every check
  readonly verdict?: MemoryWriteVerdict;
}

export interface GatedRetireRequest {
  readonly target: VersionRef;
  readonly intentQuote?: string;
  readonly caller: WriteCaller;
  readonly verdict?: MemoryWriteVerdict;
}

export interface GatedPinRequest {
  readonly target: VersionRef;
  readonly caller: WriteCaller;

  // what the decision point said; a pin with none waits for review
  readonly verdict?: MemoryWriteVerdict;
}

export interface UnpinRequest {
  readonly itemID: string;
  readonly caller: WriteCaller;
}

export type WriteOutcome =
  | { readonly status: 'applied'; readonly itemID: string; readonly version: number }
  | {
      readonly status: 'proposed';
      readonly proposalID: string;
      readonly shortID: string;
      readonly reason: ReviewReason;
      readonly merged: boolean;
    };

export interface ImageRef {
  readonly messageSequence: number;
  readonly image: number;
}

export interface MemoryWrites {
  readonly remember: (request: GatedRememberRequest) => Promise<WriteOutcome>;
  readonly editLabels: (request: GatedLabelEditRequest) => Promise<WriteOutcome>;
  readonly retire: (request: GatedRetireRequest) => Promise<WriteOutcome>;
  readonly pin: (request: GatedPinRequest) => Promise<WriteOutcome>;
  readonly unpin: (request: UnpinRequest) => Promise<WriteOutcome>;

  // the sources that the decision point reads for a write, from the quote the gate finds
  readonly readRememberSources: (request: GatedRememberRequest) => Promise<readonly WriteSource[]>;
  readonly readRetireSources: (request: GatedRetireRequest) => Promise<readonly WriteSource[]>;

  // the subject of an item, which a rule reads when a call leaves it out
  readonly readItemSubject: (itemID: string) => Promise<MemorySubject>;

  // the labels of an item, which a call that names only some of them keeps the rest of
  readonly readItemLabels: (itemID: string) => Promise<Labels>;

  // the topics that exist, so a write reuses the spelling of one that does
  readonly readTopics: (excludedItemID: string | null) => Promise<readonly string[]>;

  // Moves a whole topic or a list of items to a topic and subject, in one transaction. It writes
  // what a label-only edit writes for each item, and it throws a refusal for a move of nothing, of
  // an unknown item or onto the same topic and subject.
  readonly retopic: (request: RetopicRequest) => Promise<RetopicPlan>;

  // what a move would change, or the refusal it would earn, without writing anything
  readonly readRetopicPlan: (
    source: RetopicSource,
    target: RetopicTarget,
  ) => Promise<RetopicPlanResult>;

  // the IDs of the items that a call's approval card showed, or null when the card is gone
  readonly readRetopicShown: (callSequence: number) => Promise<readonly string[] | null>;

  // Erases the approval card that a call stored with its record when an item the card names is
  // being forgotten, so no copy of its gist outlives the item.
  readonly removeRetopicCardOfForgotten: (
    callSequence: number,
    itemIDs: readonly string[],
  ) => Promise<void>;

  // sets the order a topic's folded rows show their items in, and returns the topic's spelling
  readonly writeFoldOrder: (request: FoldOrderRequest) => Promise<string>;
}

export type WriteSource = Extract<RuleSource, 'owner' | 'outside' | 'task'>;

export interface ModelWriteStore {
  readonly writes: Pick<
    MemoryWrites,
    | 'remember'
    | 'editLabels'
    | 'retire'
    | 'pin'
    | 'unpin'
    | 'readRememberSources'
    | 'readRetireSources'
    | 'readItemSubject'
    | 'readItemLabels'
    | 'readTopics'
    | 'retopic'
    | 'readRetopicPlan'
    | 'readRetopicShown'
    | 'removeRetopicCardOfForgotten'
    | 'writeFoldOrder'
  >;
  readonly renderReviewReason: (reason: ReviewReason) => string;
}

export interface MemoryProposal {
  readonly proposalID: string;
  readonly operation: ProposalOperationKind;
  readonly itemID: string;
  readonly targetVersion: number | null;
  readonly isPinned: boolean;

  readonly subject: MemorySubject;
  readonly newSubject: MemorySubject | null;

  readonly reason: ReviewReason;
  readonly actionHash: string;
  readonly origin: ProposalOrigin;
  readonly source: ContentSource;
  readonly createdAt: number;

  // the lapse that the shared proposal row holds
  readonly lapseAt: number;

  readonly sources: readonly ProposalSource[];

  readonly text: string;
  readonly quote: string | null;
  readonly evidence: QuoteEvidence | null;

  readonly image: ProposalImage | null;

  readonly until: number | null;

  readonly labels: ProposalLabels | null;
}

interface ProposalLabels extends Labels {
  readonly isLabelOnly: boolean;
}

export interface ProposalImage extends ImageRef {
  readonly thread: string;
}

export interface ProposalSource {
  readonly origin: ProposalOrigin;
  readonly thread: string | null;
  readonly taskID: string | null;
  readonly model: string | null;
  readonly proposedAt: number;
}

export interface ProposalAnswer {
  readonly proposalID: string;
  readonly actionHash: string;
  readonly identityID: string;
  readonly editedText?: string;

  readonly revisionOf?: VersionRef;

  readonly ignoreCloseMatch?: boolean;

  readonly writeInTransaction?: WriteInTransaction;

  // Runs after the approved write, in its transaction, with the ID of the approval it made. The
  // settlement of the shared proposal row is written here, so it names the approval.
  readonly writeSettlement?: (tx: Transaction<unknown>, approvalID: string) => Promise<void>;
}

export interface ProposalRejection {
  readonly proposalID: string;
  readonly actionHash: string;
  readonly identityID: string;
  readonly reason?: string;

  readonly writeInTransaction?: WriteInTransaction;
}

export type ApprovalResult =
  | { readonly status: 'applied'; readonly itemID: string; readonly version: number }
  | { readonly status: 'close_match'; readonly item: CloseMatch };

export interface CloseMatch {
  readonly itemID: string;
  readonly version: number;
  readonly text: string;
}

export interface PendingFilter {
  readonly subjects?: readonly MemorySubject[];
}

export interface ProposalLapse {
  readonly proposalID: string;
  readonly writeInTransaction: WriteInTransaction;
}

export interface MemoryProposals {
  readonly listPending: (filter?: PendingFilter) => Promise<readonly MemoryProposal[]>;
  readonly approve: (answer: ProposalAnswer) => Promise<ApprovalResult>;
  readonly reject: (rejection: ProposalRejection) => Promise<void>;

  // Lapses one due proposal in a transaction of its own, which calls writeInTransaction first.
  readonly lapseProposal: (lapse: ProposalLapse) => Promise<boolean>;

  // closes the keys of the proposals that closed, which the sweep runs after a commit
  readonly lapse: () => Promise<number>;

  readonly readRejectedEdits: (
    proposalIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}

export interface NoticeEntry {
  readonly itemID: string;
  readonly change: NoticeChange;
  readonly version: number | null;
  readonly proposalID: string | null;
  readonly sequence: number;
}

export interface MemoryNotice {
  readonly noticeKey: string;
  readonly thread: string | null;
  readonly remembered: number;
  readonly retired: number;
  readonly proposed: number;
  readonly entries: readonly NoticeEntry[];
}

export interface MemoryProposalTable {
  readonly proposal_id: string;
  readonly item_id: string;
  readonly is_new_item: number;
  readonly operation: ProposalOperationKind;
  readonly target_version: number | null;
  readonly is_pinned: number;

  readonly review_reason: string;
  readonly action_hash: string;
  readonly sealed: string;
  readonly evidence: string | null;
  readonly origin: ProposalOrigin;
  readonly source: ContentSource;
  readonly task_id: string | null;
  readonly thread: string | null;
  readonly cap_group: string;
  readonly checks: string | null;
  readonly model: string | null;
  readonly notice_key: string | null;
  readonly created_sequence: number;
  readonly created_at: number;
  readonly resolved_sequence: number | null;

  readonly kind: 'fact' | 'self';
  readonly subject: MemorySubject | null;
  readonly new_subject: MemorySubject | null;

  readonly sealed_labels: string | null;
  readonly target_revision: number | null;
  readonly is_label_only: number;
}

export interface MemoryNoticeEntryTable {
  readonly entry_key: string;
  readonly notice_key: string;
  readonly thread: string | null;
  readonly item_id: string;
  readonly version: number | null;
  readonly change: MemoryChange | 'proposed';
  readonly proposal_id: string | null;
  readonly sequence: number;
  readonly recorded_at: number;
}

// the notice entries of the writes that add no text version: a label edit, a pin and an unpin
export interface MemoryChangeNoticeTable {
  readonly entry_key: string;
  readonly notice_key: string;
  readonly thread: string | null;
  readonly item_id: string;
  readonly change: Exclude<NoticeChange, MemoryChange | 'proposed'>;
  readonly sequence: number;
  readonly recorded_at: number;
}

export interface MemoryForgottenEvidenceTable {
  readonly evidence_key: string;
  readonly record_sequence: number;
  readonly item_id: string;
}

export type MemoryProposalRow = Selectable<MemoryProposalTable>;
