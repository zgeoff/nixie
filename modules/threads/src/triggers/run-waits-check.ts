import type { NextWake, WorkerContext } from '@heynixie/kernel';
import { OVER_UNTIL_MS } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { pickNextCheck } from './pick-next-check.ts';
import type { TriggerDeps, WaitRow } from './types.ts';
import { writeWaitChecked } from './write-wait-checked.ts';

// Checks each wait in a commit of its own, so a feature that fails to hear of one holds up no other.
export async function runWaitsCheck(
  ctx: Pick<WorkerContext<ThreadsScope>, 'read' | 'write'>,
  deps: TriggerDeps,
  sourceGoneMs: number,
): Promise<NextWake> {
  const kept = await ctx.read((tx) =>
    tx.db
      .selectFrom('threads_waits')
      .select(['wait_id', 'trigger_name', 'until_ms', 'is_forgotten'])
      .orderBy('wait_id')
      .execute(),
  );

  const offers = deps.getKnown().offers;
  const errors: unknown[] = [];

  for (const row of kept) {
    // The waiter still needs to hear that its wait was forgotten while the source is away.
    if (row.until_ms === OVER_UNTIL_MS && !offers.has(row.trigger_name)) {
      continue;
    }

    try {
      await ctx.write((tx) => writeWaitChecked(tx, deps, row.wait_id, sourceGoneMs));
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, `${String(errors.length)} waits could not be checked`);
  }

  const left = await ctx.read((tx) =>
    tx.db
      .selectFrom('threads_waits')
      .select(['until_ms', 'gone_since_ms', 'broken', 'is_forgotten'])
      .execute(),
  );

  // One left that is over waits for its source to come back, which a start brings and no time does.
  const standing = left.filter((row) => !isOver(row));

  return { nextAtMs: pickNextCheck(standing, sourceGoneMs) };
}

// Whether the wait hears nothing more, and stays only for its source to hear that it ended.
function isOver(row: Pick<WaitRow, 'until_ms' | 'is_forgotten'>): boolean {
  return row.is_forgotten === 1 || row.until_ms === OVER_UNTIL_MS;
}
