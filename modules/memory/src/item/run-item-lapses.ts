import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import { writeRetirement } from '../retirement/write-retirement';
import type { MemoryTables, StoreParts, VersionRef } from '../types';
import { MemoryItemNotFoundError } from '../utils/error/memory-item-not-found-error';
import { MemoryStateError } from '../utils/error/memory-state-error';
import { StaleVersionError } from '../utils/error/stale-version-error';

export async function runItemLapses(parts: StoreParts): Promise<number> {
  const due = await parts.context.log.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['item_id', 'version', 'label_edits'])
    .where('state', '=', 'active')
    .where('until', '<=', parts.context.gate.clock.now())
    .orderBy('until')
    .execute();

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('memory.lapse.read', { kind: 'memory', id: null });
  }

  let lapsed = 0;
  const failures: unknown[] = [];

  for (const row of due) {
    let outcome: { isLapsed: boolean; error: unknown };

    try {
      const isLapsed = await tryWriteLapse(parts, {
        itemID: row.item_id,
        version: row.version + row.label_edits,
      });

      outcome = { isLapsed, error: null };
    } catch (error: unknown) {
      outcome = { isLapsed: false, error };
    }

    if (outcome.isLapsed) {
      lapsed += 1;
    }

    if (outcome.error !== null) {
      failures.push(outcome.error);
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `the lapse sweep retired ${String(lapsed)} memory items and failed on ${String(failures.length)}`,
    );
  }

  return lapsed;
}

async function tryWriteLapse(parts: StoreParts, target: VersionRef): Promise<boolean> {
  try {
    await writeRetirement(parts, {
      target,
      provenance: {
        origin: 'lapse',
        source: 'owner',
        taskID: null,
        proposalID: null,
        checks: null,
      },
    });

    return true;
  } catch (error) {
    // A write between the read and the retirement changed the item, so the next sweep reads it again.
    if (
      error instanceof StaleVersionError ||
      error instanceof MemoryStateError ||
      error instanceof MemoryItemNotFoundError
    ) {
      return false;
    }

    throw error;
  }
}
