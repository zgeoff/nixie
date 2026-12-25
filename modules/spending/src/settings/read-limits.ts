import type { ReadTx } from '@heynixie/kernel';
import type { Limits, PaidTool, Period, SpendingScope } from '../types.ts';
import { spendingSettings } from './spending-settings.ts';

type SetLimits = Readonly<Record<string, Readonly<Partial<Record<Period, number>>>>>;

export interface LimitsRead {
  // false when what the user set can't be read. limitsOf then gives the app's list, which may be more
  // than the user allows, so nothing may be charged against it.
  readonly isKnown: boolean;
  readonly limitsOf: (tool: PaidTool) => Limits;

  // What the user set, by tool, or nothing while it can't be read.
  readonly set: SetLimits;

  // Whether nixie holds every change of the allowances.
  readonly isWhole: boolean;
}

// Each tool's allowances: what the user set, over the app's list.
export async function readLimits(tx: ReadTx<SpendingScope>): Promise<LimitsRead> {
  const read = await spendingSettings.read(tx);
  const isWhole = await tx.readIsWhole([spendingSettings.projection.name]);

  const isKnown =
    (isWhole || read.values.isSetAgain) && read.issues.every((issue) => issue.key !== 'allowances');

  const set = isKnown ? read.values.allowances : {};

  return {
    isKnown,
    limitsOf: (tool) => ({ ...tool.limits, ...set[tool.tool] }),
    set,
    isWhole,
  };
}
