import type { Log } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readItemDetail } from '../item/read-item-detail';
import type { MemoryTables, VersionRef } from '../types';
import { requireItem } from '../utils/item/require-item';
import { readEvidenceSequences } from '../utils/read-evidence-sequences';
import type { ForgetPreview } from '../view/memory-view';

export async function readForgetPreview(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  target: VersionRef,
): Promise<ForgetPreview> {
  const db = log.writer.db.$extendTables<MemoryTables>();

  await requireItem(db, { target, operation: 'forget', states: ['active', 'retired'] });

  const [detail, evidenceSequences, proposals] = await Promise.all([
    readItemDetail(log, target.itemID),
    readEvidenceSequences(db, target.itemID),
    db
      .selectFrom('memory_proposals')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('item_id', '=', target.itemID)
      .executeTakeFirstOrThrow(),
  ]);

  invariant(detail);

  return {
    ...detail,
    lost: { evidenceMessages: evidenceSequences.length, proposals: proposals.count },
  };
}
