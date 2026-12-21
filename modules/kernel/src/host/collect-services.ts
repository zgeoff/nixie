import type { Feature, InstalledUse, Service } from '../types.ts';

export type CollectedServices =
  | {
      readonly kind: 'collected';

      // Each service's owner, then each feature, in the order the plan lists them.
      readonly owners: readonly Feature[];
      readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;

      // The names beside operations that the uses install, each of which takes a row in the
      // capabilities table.
      readonly rowNames: readonly string[];
    }
  | { readonly kind: 'refused'; readonly issue: string };

// Checks the plan's services against the features that use them, before anything migrates.
export function collectServices(
  services: readonly Service[],
  features: readonly Feature[],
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

    keys.add(service.key);
  }

  const owners = services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  const uses = new Map<string, InstalledUse[]>(services.map((service) => [service.key, []]));

  // A service's owner may use another service, as any feature does.
  for (const feature of [...owners, ...features]) {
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

  const rowNames = services.flatMap(
    (service) => service.listRowNames?.(uses.get(service.key) ?? []) ?? [],
  );

  return { kind: 'collected', owners: [...owners, ...features], uses, rowNames };
}
