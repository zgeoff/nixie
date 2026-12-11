import type { ContentSource } from '@heynixie/log/records';
import type { Selectable } from 'kysely';
import type { MemorySubject, ProposalOperationKind, ProposalOrigin } from '../types';

// A table that old memory proposals filled. Nothing writes it now, and the upgrade reads it to list
// the proposals it lapses.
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

export type MemoryProposalRow = Selectable<MemoryProposalTable>;
