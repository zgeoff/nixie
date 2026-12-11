import type { WriteTransaction } from '@heynixie/log/records';
import { probeStepCut } from './probe-step-cut';
import { StepCutError } from './step-cut-error';
import type { StepWriter } from './types';

// Run it in each write of the step, after its lease check.
export async function requireStepUncut(tx: WriteTransaction, loop: StepWriter): Promise<void> {
  const isCut = await probeStepCut(tx, loop);

  if (isCut) {
    throw new StepCutError();
  }
}
