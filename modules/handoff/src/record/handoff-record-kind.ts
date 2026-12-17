export type HandoffRecordKind = 'delivery.sent' | 'handoff.committed' | 'handoff.reminder_taken';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<HandoffRecordKind, true> {}
}
