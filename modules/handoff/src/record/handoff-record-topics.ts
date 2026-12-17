import type { LiveTopic } from '@heynixie/log/records';
import type { HandoffRecordKind } from './handoff-record-kind';

// The topics each handoff record kind changes, which the host registers with the log. No client
// reads a handoff record live, so each kind changes none.
export const handoffRecordTopics = {
  'delivery.sent': [],
  'handoff.committed': [],
  'handoff.reminder_taken': [],
} as const satisfies Record<HandoffRecordKind, readonly LiveTopic[]>;
