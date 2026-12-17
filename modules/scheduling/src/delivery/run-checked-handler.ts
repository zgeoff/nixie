import type { WriteTx } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import type { Due, DueHandler, DueResult, SchedulingScope } from '../types.ts';

// Runs as scheduling's own port, around the receiver's. A result outside DueResult throws here, so
// this port's savepoint rolls back the receiver's writes and the timer backs off like a throw.
export async function runCheckedHandler(
  tx: WriteTx<SchedulingScope>,
  handler: DueHandler,
  due: Due,
): Promise<DueResult> {
  const result: unknown = await handler(tx.wired, due);

  if (!isDueResult(result)) {
    throw new TypeError(
      `the ${due.topic} handler returned ${JSON.stringify(result)}; return { kind: 'done' } or { kind: 'retry', reason }`,
    );
  }

  return result;
}

function isDueResult(value: unknown): value is DueResult {
  return match(value)
    .with({ kind: 'done' }, () => true)
    .with({ kind: 'retry', reason: P.string }, () => true)
    .otherwise(() => false);
}
