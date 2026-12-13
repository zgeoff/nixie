export type ComputerTakeoverRecordKind =
  | 'computer.watch_changed'
  | 'computer.takeover_started'
  | 'computer.takeover_ended'
  | 'computer.handover_asked'
  | 'computer.handover_closed';

type ComputerTakeoverErasableRecordKind = 'computer.takeover_ended' | 'computer.handover_asked';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<ComputerTakeoverRecordKind, true> {}

  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface ErasableRecordKinds extends Record<ComputerTakeoverErasableRecordKind, true> {}
}
