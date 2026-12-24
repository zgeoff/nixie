import type { NextWake, WorkerContext } from '@heynixie/kernel';
import { OVER_UNTIL_MS } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { pickNextCheck } from './pick-next-check.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitChecked } from './write-wait-checked.ts';

// Checks each wait in a commit of its own, so a feature that fails to hear of one holds up no other.
export async function runWaitsCheck(
  ctx: Pick<WorkerContext<ThreadsScope>, 'read' | 'write'>,
  deps: TriggerDeps,
  sourceGoneMs: number,
): Promise<NextWake> {
  const kept = await ctx.read((tx) =>
    tx.db.selectFrom('threads_waits').select('wait_id').orderBy('wait_id').execute(),
  );

  const errors: unknown[] = [];

  for (const row of kept) {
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
      .select(['until_ms', 'gone_since_ms', 'broken'])

      // One left forgotten or over waits for its source to come back, which a start brings and no time
      // does.
      .where('is_forgotten', '=', 0)
      .where((eb) => eb.or([eb('until_ms', 'is', null), eb('until_ms', '!=', OVER_UNTIL_MS)]))
      .execute(),
  );

  return { nextAtMs: pickNextCheck(left, sourceGoneMs) };
}
