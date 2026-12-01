import type { LiveTopic } from '@heynixie/log/records';
import type { ConnectionRecordKind } from './connection-record-kind';

// The topics each record kind changes, which the server registers with the log.
export const connectionRecordTopics = {
  'connection.revocation_recorded': ['connections'],
  'connection.client_registered': ['connections'],
  'connection.client_removed': ['connections'],
  'connection.connected': ['connections'],
  'connection.consent_discarded': [],
  'connection.call_failed': [],
  'connection.status_reached': [],
  'connection.break_lasted': [],
  'connection.run_without': [],
  'connection.turned_off': ['connections'],
  'connection.turned_on': ['connections'],
} as const satisfies Record<ConnectionRecordKind, readonly LiveTopic[]>;
