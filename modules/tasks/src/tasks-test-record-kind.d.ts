export type TasksTestRecordKind =
  | 'turn_finished'
  | 'memory.proposal_rejected'
  | 'skills.write_rejected'
  | 'call.rang'
  | 'call.started'
  | 'call.answered'
  | 'call.ended'
  | 'call.spoke'
  | 'call.handed_off'
  | 'call.heard_cut'
  | 'call.closing'
  | 'conversation.surroundings'
  | 'device.page_event'
  | 'device.status_changed'
  | 'ops.closed'
  | 'ops.event'
  | 'ops.other'
  | 'ops.started'
  | 'timer.fird';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<TasksTestRecordKind, true> {}
}
