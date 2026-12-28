import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { writeSettled } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface FailedAction {
  readonly actionID: ActionID;
  readonly reason: string;

  // What Activity shows the action read before it failed.
  readonly reads: readonly SubjectRef[];
}

// Settles an action that its own code failed.
export function writeFailed(ktx: KernelWriteTx, failed: FailedAction): Promise<SettledResult> {
  const actionID = failed.actionID;
  const result: SettledResult = { kind: 'failed', actionID, reason: failed.reason };

  return writeSettled(ktx, actionID, result, failed.reads);
}
