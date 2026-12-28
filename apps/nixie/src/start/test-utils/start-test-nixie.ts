import { openPublicNetwork } from '../open-nixie-host.ts';
import type { OpenedHost } from '../open-nixie-host.ts';
import { buildTestNixie } from './build-test-nixie.ts';
import { startInlineNixie } from './start-inline-nixie.ts';
import type { TestNixiePlan } from './types.ts';

// Use it for how the standard distribution is wired; for what a feature does, use startTestDistribution.
// Starts as nixie start does, adding what the test gives, with its queries on the test's thread.
// Nothing here registers a cleanup: the caller stops the host.
export function startTestNixie(plan: TestNixiePlan): Promise<OpenedHost> {
  const network = plan.network;

  return startInlineNixie(plan.config, plan.deps, {
    openNetwork: network === undefined ? openPublicNetwork : () => network,
    buildNixie: (actors, parts) => {
      const wired =
        plan.guestProxies === undefined ? parts : { ...parts, guestProxies: plan.guestProxies };

      const nixie = buildTestNixie(actors, wired, plan.add, plan.surfaces);

      plan.onBuilt?.(nixie);

      return nixie;
    },
  });
}
