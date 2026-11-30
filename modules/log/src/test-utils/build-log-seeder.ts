import type { LogSeederDeps } from './log-seeder-deps';
import { seedDriftedThread } from './seed-drifted-thread';
import { seedRecord } from './seed-record';
import { seedSpendRouteHold } from './seed-spend-route-hold';
import { seedSpendStop } from './seed-spend-stop';
import { seedSpendStopCleared } from './seed-spend-stop-cleared';
import { seedUnreadableAttachmentRecord } from './seed-unreadable-attachment-record';

export function buildLogSeeder(deps: LogSeederDeps) {
  return {
    record: (input: Parameters<typeof seedRecord>[1]) => seedRecord(deps, input),
    spendStop: () => seedSpendStop(deps),
    spendRouteHold: (input: Parameters<typeof seedSpendRouteHold>[1]) =>
      seedSpendRouteHold(deps, input),
    spendStopCleared: () => seedSpendStopCleared(deps),
    driftedThread: (input: Parameters<typeof seedDriftedThread>[1]) =>
      seedDriftedThread(deps, input),
    unreadableAttachmentRecord: (input: Parameters<typeof seedUnreadableAttachmentRecord>[1]) =>
      seedUnreadableAttachmentRecord(deps, input),
  };
}
