import { expect, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import { buildNixie } from '../../start/build-nixie.ts';
import { LISTED_ACTORS } from '../../start/constants.ts';
import type { NixieWiring } from '../../start/open-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildNixieBeforeAgents } from './build-nixie-before-agents.ts';

function setupTest() {
  const parts = { homeZone: 'UTC', clock: systemClock, ids: systemIDs, log: () => {} };

  return {
    listInstalled: (build: NixieWiring['buildNixie']) => {
      const nixie = build(LISTED_ACTORS, parts);

      return {
        features: nixie.plan.features.map((feature) => feature.name),
        operations: nixie.capabilities.rows.map(String),
      };
    },
  };
}

test('it leaves out only the agents feature and its operations', () => {
  const ctx = setupTest();
  const before = ctx.listInstalled(buildNixieBeforeAgents);
  const today = ctx.listInstalled(buildNixie);

  expect(before).toStrictEqual({
    features: today.features.filter((name) => name !== 'agents'),
    operations: today.operations.filter((name) => !name.startsWith('agents.')),
  });
});
