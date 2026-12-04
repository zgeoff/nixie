import type { RecordTopics } from './register-record-topics';

// The topics of the kinds this module owns. A reset rebuilds the task list, and a pause
// reaches the pause the client reads. An erasure changes what the memory page and the
// notebook show, whichever kind it takes.
export const logRecordTopics = {
  'erasure.started': ['memory', 'notebook', 'vault'],
  'erasure.finished': ['memory', 'notebook', 'vault'],
  log_reset: ['tasks'],
  'nixie.paused': ['nixie', 'tasks'],
  'nixie.resumed': ['nixie', 'tasks'],
  'nixie.task_exempted': ['nixie', 'tasks'],
  'recovery.started': ['nixie', 'tasks'],
} as const satisfies RecordTopics;
