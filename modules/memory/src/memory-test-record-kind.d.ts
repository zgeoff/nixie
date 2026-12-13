export type MemoryTestErasableKind = 'call.spoke';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kind above to the registry
  interface ErasableRecordKinds extends Record<MemoryTestErasableKind, true> {}
}
