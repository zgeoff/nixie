import type { FeatureID } from '@heynixie/contract';
import type { AnyPartDeclaration } from '../types';
import { PartPlanError } from './part-plan-error';

export interface PartPlan<Values> {
  // the parts of the features that are on, and every core part, in declared order
  readonly parts: readonly AnyPartDeclaration<Values>[];

  // the names of the parts that a feature that is off left out
  readonly leftOut: ReadonlySet<keyof Values>;
}

// Leaves out each part whose feature is off, and throws when a part's declarations break a rule of
// features: a core part that needs a feature part, a feature part that needs another feature's part
// without requiring that feature, or a part that requires a feature that is off.
export function planParts<Values>(
  featuresOn: readonly FeatureID[],
  declarations: readonly AnyPartDeclaration<Values>[],
): PartPlan<Values> {
  const featureOf = new Map<keyof Values, FeatureID | undefined>();

  for (const part of declarations) {
    if (featureOf.has(part.name)) {
      throw new PartPlanError(`duplicate part ${String(part.name)}`);
    }

    featureOf.set(part.name, part.feature);
  }

  for (const declaration of declarations) {
    if (declaration.feature === undefined) {
      for (const name of declaration.needs) {
        const needed = featureOf.get(name);

        if (needed !== undefined) {
          throw new PartPlanError(
            `core part ${String(declaration.name)} lists part ${String(name)} of the ${needed} feature in needs. Use needsIfEnabled to wait for it or uses to read it later with parts.find.`,
          );
        }
      }
    }
  }

  const parts: AnyPartDeclaration<Values>[] = [];

  const leftOut = new Set<keyof Values>();

  for (const declaration of declarations) {
    if (declaration.feature !== undefined && !featuresOn.includes(declaration.feature)) {
      leftOut.add(declaration.name);
      continue;
    }

    for (const required of declaration.requires ?? []) {
      if (!featuresOn.includes(required)) {
        throw new PartPlanError(
          `part ${String(declaration.name)} of the ${declaration.feature ?? 'core'} feature requires the ${required} feature, which is off. Turn ${required} on in the config, or turn ${declaration.feature ?? 'its feature'} off.`,
        );
      }
    }

    for (const name of declaration.needs) {
      const needed = featureOf.get(name);

      if (
        declaration.feature !== undefined &&
        needed !== undefined &&
        needed !== declaration.feature &&
        !(declaration.requires ?? []).includes(needed)
      ) {
        throw new PartPlanError(
          `part ${String(declaration.name)} of the ${declaration.feature} feature lists part ${String(name)} of the ${needed} feature in needs, but does not require the ${needed} feature. Add ${needed} to its requires.`,
        );
      }
    }

    parts.push(declaration);
  }

  const providers = new Map<symbol, (keyof Values)[]>();

  for (const part of parts) {
    for (const offer of part.offers ?? []) {
      const slot = offer.slot;
      const names = providers.get(slot.key) ?? [];

      if (slot.single && names.length > 0) {
        throw new PartPlanError(
          `Both ${String(names[0])} and ${String(part.name)} provide ${slot.name}`,
        );
      }

      providers.set(slot.key, [...names, part.name]);
    }
  }

  const bound: AnyPartDeclaration<Values>[] = [];

  for (const part of parts) {
    const dependencies = new Set<keyof Values>();

    for (const slot of part.consumes ?? []) {
      if (slot.single && !providers.has(slot.key)) {
        throw new PartPlanError(
          `part ${String(part.name)} requires ${slot.name}, but no enabled part provides it`,
        );
      }
    }

    for (const slot of [...(part.consumes ?? []), ...(part.optional ?? [])]) {
      for (const name of providers.get(slot.key) ?? []) {
        dependencies.add(name);
      }
    }

    const planned = dependencies.size === 0 ? part : { ...part, waitsFor: [...dependencies] };

    bound.push(planned);
  }

  return { parts: bound, leftOut };
}
