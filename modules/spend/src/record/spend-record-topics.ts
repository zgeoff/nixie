import type { LiveTopic } from '@heynixie/log/records';
import type { SpendRecordKind } from './spend-record-kind';

// The topics each record kind changes, which the server registers with the log. A stop reaches the
// pause the client reads and the task list, and a hold and a wait notice reach the task list.
export const spendRecordTopics = {
  'spend.limit_raised': ['spend'],
  'spend.count_set': ['spend'],
  'spend.stop_tripped': ['spend', 'nixie', 'tasks'],
  'spend.stop_cleared': ['spend', 'nixie', 'tasks'],
  'spend.route_stopped': ['spend', 'tasks'],
  'spend.route_restated': ['spend', 'tasks'],
  'spend.route_cleared': ['spend', 'tasks'],
  'spend.route_held': ['spend', 'tasks'],
  'spend.provider_stopped': ['spend', 'tasks'],
  'spend.provider_restated': ['spend', 'tasks'],
  'spend.provider_cleared': ['spend', 'tasks'],
  'spend.provider_held': ['spend', 'tasks'],
  'spend.wait_notice': ['tasks'],
} as const satisfies Record<SpendRecordKind | 'spend.wait_notice', readonly LiveTopic[]>;
