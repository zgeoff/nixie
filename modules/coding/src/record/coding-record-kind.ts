export type CodingRecordKind =
  | 'coding.session_bound'
  | 'coding.session_named'
  | 'coding.steered'
  | 'coding.delivered'
  | 'coding.answer_held'
  | 'coding.wake_set'
  | 'coding.session_unbound'
  | 'coding.session_lost';

declare module '@heynixie/log/record-kinds' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<CodingRecordKind, true> {}
}
