import type { ReadTx } from '@heynixie/kernel';
import type { Limits, PaidTool, SpendingScope } from '../types.ts';
import { spendingSettings } from './spending-settings.ts';

export interface LimitsRead {
  // false when what the user set can't be read. limitsOf then gives the app's list, which may be more
  // than the user allows, so nothing may be charged against it.
  readonly isKnown: boolean;
  readonly limitsOf: (tool: PaidTool) => Limits;
}

// Each tool's allowances: what the user set, over the app's list.
export async function readLimits(tx: ReadTx<SpendingScope>): Promise<LimitsRead> {
  const read = await spendingSettings.read(tx);
  const isWhole = await tx.readIsWhole([spendingSettings.projection.name]);

  return {
    isKnown: isWhole && read.issues.every((issue) => issue.key !== 'allowances'),
    limitsOf: (tool) => ({ ...tool.limits, ...read.values.allowances[tool.tool] }),
  };
}
