import { OutsideWaitError } from '@heynixie/storage';
import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import type { WaitMarks } from './types.ts';

export interface SkippingWaitDeps {
  readonly context: KernelContext;
}

// Runs work in a write. When the store abandons that write because a step waited outside the
// database, runs work once more in a fresh write that skips the step, so the action records why it
// failed or was denied.
export async function withWriteSkippingWait<T>(
  deps: SkippingWaitDeps,
  work: (ktx: KernelWriteTx, marks: WaitMarks) => Promise<T>,
): Promise<T> {
  const first: { marks: WaitMarks | null } = { marks: null };

  try {
    return await deps.context.write((ktx) => {
      const marks: WaitMarks = { current: null, waited: null, signal: ktx.tx.signal };

      first.marks = marks;

      return work(ktx, marks);
    });
  } catch (error) {
    const waited = first.marks?.current ?? null;

    if (!(error instanceof OutsideWaitError) || waited === null) {
      throw error;
    }

    return deps.context.write((ktx) => work(ktx, { current: null, waited, signal: ktx.tx.signal }));
  }
}
