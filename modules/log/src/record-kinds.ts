export interface RecordKinds {
  'erasure.finished': true;
  'erasure.started': true;
  log_reset: true;
  'nixie.paused': true;
  'nixie.resumed': true;
  'nixie.task_exempted': true;
  'recovery.started': true;
  'spend.stop_tripped': true;
  'spend.stop_cleared': true;
  'spend.route_stopped': true;
  'spend.route_restated': true;
  'spend.route_cleared': true;
  'spend.route_held': true;
  'spend.provider_stopped': true;
  'spend.provider_restated': true;
  'spend.provider_cleared': true;
  'spend.provider_held': true;
  'spend.wait_notice': true;
}

// A module adds each kind whose records carry erasable fields. A kind outside it takes none.
// oxlint-disable-next-line typescript/no-empty-interface -- modules merge their kinds in
export interface ErasableRecordKinds {}
