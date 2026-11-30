export type MemoryRecordKind =
  | 'memory.approval_recorded'
  | 'memory.evidence_purge_closed'
  | 'memory.evidence_purge_started'
  | 'memory.evidence_purged'
  | 'memory.forget_started'
  | 'memory.fold_ordered'
  | 'memory.forgotten'
  | 'memory.image_offered'
  | 'memory.labelled'
  | 'memory.pin_noticed'
  | 'memory.pinned'
  | 'memory.proposal_labelled'
  | 'memory.proposal_lapsed'
  | 'memory.proposal_merged'
  | 'memory.proposal_rejected'
  | 'memory.proposal_self_noted'
  | 'memory.proposal_shared_noted'
  | 'memory.proposal_subject_changed'
  | 'memory.proposed'
  | 'memory.rated'
  | 'memory.self_noted'
  | 'memory.shared_noted'
  | 'memory.subject_changed'
  | 'memory.version_added'
  | 'memory.version_keyed'
  | 'moment_destroyed'
  | 'moment_edited'
  | 'moment_kept'
  | 'moment_linked'
  | 'moment_retired'
  | 'record.forget_started'
  | 'record.forgotten';

export type MemoryErasableRecordKind =
  | 'memory.fold_ordered'
  | 'memory.image_offered'
  | 'memory.proposal_rejected'
  | 'moment_edited'
  | 'moment_kept';

declare module '@heynixie/log/record-kinds' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<MemoryRecordKind, true> {}

  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface ErasableRecordKinds extends Record<MemoryErasableRecordKind, true> {}
}
