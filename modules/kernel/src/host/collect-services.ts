import type { AnyFeature, InstalledUse, Service } from '../types.ts';

export type CollectedServices =
  | {
      readonly kind: 'collected';

      // Each service's owner, then each feature, in the order the plan lists them.
      readonly owners: readonly AnyFeature[];
      readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;
    }
  | { readonly kind: 'refused'; readonly issue: string };

// Checks the plan's services against the features that use them, before anything migrates.
export function collectServices(
  services: readonly Service[],
  features: readonly AnyFeature[],
): CollectedServices {
  const keys = new Set<string>();
  const featureNames = new Set(features.map((feature) => feature.name));

  for (const service of services) {
    if (keys.has(service.key)) {
      return { kind: 'refused', issue: `two services have the key ${service.key}` };
    }

    if (featureNames.has(service.key)) {
      return {
        kind: 'refused',
        issue: `the service ${service.key} and a feature share the name ${service.key}`,
      };
    }

    if (service.owner !== undefined && service.owner.name !== service.key) {
      return {
        kind: 'refused',
        issue: `name the owner of the service ${service.key} ${service.key}, not ${service.owner.name}`,
      };
    }

    if (service.owner !== undefined && Object.keys(service.owner.operations).length > 0) {
      return {
        kind: 'refused',
        issue: `the service ${service.key} declares operations; only a feature declares them`,
      };
    }

    keys.add(service.key);
  }

  const uses = new Map<string, InstalledUse[]>(services.map((service) => [service.key, []]));

  for (const feature of features) {
    for (const use of feature.uses) {
      const installed = uses.get(use.service);

      if (installed === undefined) {
        return {
          kind: 'refused',
          issue: `${feature.name} uses the service ${use.service}, which the plan does not turn on; add it to the plan's services`,
        };
      }

      installed.push({ feature: feature.name, use });
    }
  }

  for (const service of services) {
    const issue = service.check?.(uses.get(service.key) ?? []) ?? null;

    if (issue !== null) {
      return { kind: 'refused', issue: `the service ${service.key} refuses: ${issue}` };
    }
  }

  const owners = services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return { kind: 'collected', owners: [...owners, ...features], uses };
}
