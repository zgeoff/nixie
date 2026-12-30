import type { WiredRead } from '@heynixie/kernel';
import type { readLegacyTaskRecords } from './read-legacy-task-records.ts';

type LegacyRecords = Awaited<ReturnType<typeof readLegacyTaskRecords>>;

type LegacyRecord = LegacyRecords['records'][number];

interface DeliveryQuery {
  readonly sender: string;
  readonly inboxIDs: readonly string[];
  readonly keys: readonly string[];
}

interface HistorySources {
  readonly pendingErasure: LegacyRecords['pendingErasure'];
  readonly recoveredErasure: ReadonlySet<string>;
  readonly readDeliveries: (wired: WiredRead, query: DeliveryQuery) => Promise<ReadonlySet<string>>;
}

// Keep each surviving inbox once. Bring forward a retained post only if no old inbox received it.
export async function readLegacyTaskHistory(
  wired: WiredRead,
  task: LegacyRecord,
  sources: HistorySources,
) {
  const toErase = new Set([
    ...sources.recoveredErasure,
    ...sources.pendingErasure.map((record) => record.thread_id),
  ]);

  const originalInboxIDs = [
    ...new Set([
      ...task.runs.map((run) => run.inboxID),
      ...(task.continuingInboxID === null ? [] : [task.continuingInboxID]),
    ]),
  ];

  const kept = task.kept.filter((item) => item.words !== null);

  const receipts = await sources.readDeliveries(wired, {
    sender: 'tasks',
    inboxIDs: originalInboxIDs,
    keys: kept.map((item) => `kept/${item.row.event_id}`),
  });

  return {
    inboxIDs: task.isErased ? [] : originalInboxIDs.filter((inboxID) => !toErase.has(inboxID)),
    kept: kept.filter((item) => !receipts.has(`kept/${item.row.event_id}`)),
  };
}
