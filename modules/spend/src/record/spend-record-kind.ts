export type SpendRecordKind =
  | 'spend.limit_raised'
  | 'spend.count_set'
  | 'spend.stop_tripped'
  | 'spend.stop_cleared'
  | 'spend.route_stopped'
  | 'spend.route_restated'
  | 'spend.route_cleared'
  | 'spend.route_held'
  | 'spend.provider_stopped'
  | 'spend.provider_restated'
  | 'spend.provider_cleared'
  | 'spend.provider_held';

// The records of other modules that the turn count folds. The spend module sits below the modules
// that write them, so it names the kinds here, and the registry merges them with their own.
export type SpendTurnKind = 'model.turn_ended' | 'worker.turn_ended';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<SpendRecordKind | SpendTurnKind, true> {}
}
