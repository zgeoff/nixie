export interface RecordKinds {
  'erasure.finished': true;
  'erasure.started': true;
  log_reset: true;
  'nixie.paused': true;
  'nixie.resumed': true;
  'nixie.task_exempted': true;
  'recovery.started': true;
}

// A module adds each kind whose records carry erasable fields. A kind outside it takes none.
// oxlint-disable-next-line typescript/no-empty-interface -- modules merge their kinds in
export interface ErasableRecordKinds {}
