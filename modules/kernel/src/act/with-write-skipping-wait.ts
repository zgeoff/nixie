import { OutsideWaitError } from '@heynixie/storage';
import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import type { WaitMarks, WaitStage } from './types.ts';

export interface SkippingWaitDeps {
  readonly context: KernelContext;
}

// Runs work in a write. When the store abandons that write because a step waited outside the
// database, runs work again in a fresh write that skips each step that waited, so the action records
// why it failed or was denied. A step waits once at most, so the writes end.
export function withWriteSkippingWait<T>(
  deps: SkippingWaitDeps,
  work: (ktx: KernelWriteTx, marks: WaitMarks) => Promise<T>,
): Promise<T> {
  return writeSkipping(deps, work, new Set());
}

async function writeSkipping<T>(
  deps: SkippingWaitDeps,
  work: (ktx: KernelWriteTx, marks: WaitMarks) => Promise<T>,
  skipped: ReadonlySet<WaitStage>,
): Promise<T> {
  const last: { marks: WaitMarks | null } = { marks: null };

  try {
    return await deps.context.write((ktx) => {
      const marks: WaitMarks = { current: null, waited: skipped, signal: ktx.tx.signal };

      last.marks = marks;

      return work(ktx, marks);
    });
  } catch (error) {
    const waited = last.marks?.current ?? null;

    if (!(error instanceof OutsideWaitError) || waited === null || skipped.has(waited)) {
      throw error;
    }

    return writeSkipping(deps, work, new Set([...skipped, waited]));
  }
}
