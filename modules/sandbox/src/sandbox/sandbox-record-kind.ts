export type SandboxRecordKind =
  | 'sandbox.created'
  | 'sandbox.grant_started'
  | 'sandbox.granted'
  | 'sandbox.slept'
  | 'sandbox.woken'
  | 'sandbox.destroyed';

declare module '@heynixie/log/record-kinds' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<SandboxRecordKind, true> {}
}
