import { callInboxKinds } from '@heynixie/calls';
import { computerInboxKinds } from '@heynixie/connectors/computer';
import { deviceInboxKinds } from '@heynixie/devices';
import { mcpInboxKinds } from '@heynixie/mcp';
import { spendInboxKinds } from '@heynixie/spend';
import { inboxKinds } from '@heynixie/tasks/inbox';
import type { InboxKind } from '@heynixie/tasks/inbox';

interface InboxKindsConfig {
  readonly computer?: unknown;
  readonly voice?: unknown;
  readonly devices?: unknown;
  readonly mcp?: unknown;
  readonly spendStop?: unknown;
}

// Fills the inbox kinds that the features add, and leaves out those of a feature that is off. It runs
// before any part starts, because the log's projections read the list from the first record.
export function fillInboxKinds(config: InboxKindsConfig): void {
  const kinds: readonly InboxKind[] = [
    ...(config.computer === undefined ? [] : computerInboxKinds),
    ...(config.voice === undefined ? [] : callInboxKinds),
    ...(config.devices === undefined ? [] : deviceInboxKinds),
    ...(config.mcp === undefined ? [] : mcpInboxKinds),
    ...(config.spendStop === undefined ? [] : spendInboxKinds),
  ];

  inboxKinds.set(kinds);
}
