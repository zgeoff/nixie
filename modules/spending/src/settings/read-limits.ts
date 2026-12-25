import type { ReadTx } from '@heynixie/kernel';
import { CHARGES_PROJECTION } from '../projections/charges-projection.ts';
import type { Limits, PaidTool, SpendingScope } from '../types.ts';
import { collectHealed } from './collect-healed.ts';
import type { HealedMarks } from './collect-healed.ts';
import { spendingSettings } from './spending-settings.ts';

type SetLimits = Readonly<Record<string, Partial<Limits>>>;

export interface LimitsRead {
  // false when what the user set can't be read. limitsOf then gives the app's list, which may be more
  // than the user allows, so nothing may be charged against it.
  readonly isKnown: boolean;
  readonly limitsOf: (tool: PaidTool) => Limits;

  // What the user set, by tool, or nothing while it can't be read.
  readonly set: SetLimits;

  // The last date that a charge nixie can't read may carry, or null while the user never set an
  // allowance to go on without it.
  readonly lostThrough: string | null;

  // The marks that no longer hold, which the next write takes off.
  readonly healed: HealedMarks;
}

// Each tool's allowances: what the user set, over the app's list.
export async function readLimits(tx: ReadTx<SpendingScope>): Promise<LimitsRead> {
  const read = await spendingSettings.read(tx);
  const isWhole = await tx.readIsWhole([spendingSettings.projection.name]);

  const isKnown =
    (isWhole || read.values.isSetAgain) && read.issues.every((issue) => issue.key !== 'allowances');

  const hasCharges = await tx.readIsWhole([CHARGES_PROJECTION.name]);

  const set = isKnown ? read.values.allowances : {};

  return {
    isKnown,
    limitsOf: (tool) => ({ ...tool.limits, ...set[tool.tool] }),
    set,
    lostThrough: read.values.lostThrough,
    healed: collectHealed({
      hasSettings: isWhole,
      hasCharges,
      isSetAgain: read.values.isSetAgain,
      lostThrough: read.values.lostThrough,
    }),
  };
}
