import type { LiveTopic } from '@heynixie/log/records';
import type { CallRecordKind } from './call-record-kind';

// The topics each record kind changes, which the server registers with the log. A call is a task,
// so the 4 kinds that open, answer, reconnect or end it change what the task list shows.
export const callRecordTopics = {
  'call.rang': [],
  'call.started': ['tasks', 'calls'],
  'call.answered': ['tasks', 'calls'],
  'call.reconnected': ['calls'],
  'call.ended': ['tasks', 'calls'],
  'call.spoke': [],
  'call.handed_off': [],
  'call.heard_cut': [],
  'call.turn_timed': [],
  'call.closing': [],
  'call.do_not_disturb_set': ['calls'],
} as const satisfies Record<CallRecordKind, readonly LiveTopic[]>;
