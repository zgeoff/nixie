import type { FeatureID } from '@heynixie/contract';
import type { AnyPartDeclaration } from '../types';
import { PartPlanError } from './part-plan-error';

export interface PartPlan<Values> {
  // the parts of the features that are on, and every core part, in declared order
  readonly parts: readonly AnyPartDeclaration<Values>[];

  // the names of the parts that a feature that is off left out
  readonly leftOut: ReadonlySet<keyof Values>;
}

export function planParts<Values>(
  featuresOn: readonly FeatureID[],
  declarations: readonly AnyPartDeclaration<Values>[],
  absent: readonly (keyof Values)[] = [],
): PartPlan<Values> {
  const parts = declarations.filter(
    (part) => part.feature === undefined || featuresOn.includes(part.feature),
  );

  const providers = new Map<keyof Values, AnyPartDeclaration<Values>>();

  for (const part of parts) {
    const previous = providers.get(part.name);

    if (previous !== undefined) {
      throw new PartPlanError(
        `duplicate providers for ${String(part.name)} from ${previous.feature ?? 'core'} and ${part.feature ?? 'core'}`,
      );
    }

    providers.set(part.name, part);
  }

  const leftOut = new Set(
    [...absent, ...declarations.map((part) => part.name)].filter((name) => !providers.has(name)),
  );

  for (const part of parts) {
    for (const name of part.needs) {
      if (leftOut.has(name)) {
        throw new PartPlanError(
          `part ${String(part.name)} needs ${String(name)}, but no provider is enabled`,
        );
      }

      const provider = providers.get(name);

      if (part.feature === undefined && provider?.feature !== undefined) {
        throw new PartPlanError(
          `core part ${String(part.name)} lists part ${String(name)} of the ${provider.feature} feature in needs. Use needsIfEnabled or uses.`,
        );
      }
    }
  }

  return { parts, leftOut };
}
