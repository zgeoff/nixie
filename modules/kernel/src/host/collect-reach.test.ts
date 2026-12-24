import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildStall } from '../test-utils/build-market.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { collectReach } from './collect-reach.ts';

test('it gives an operation of one feature no part in the grant of another', async () => {
  const gardenKit = defineFeature<object>()({ name: 'garden', subjects: {}, migrations: [] });
  const shedKit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const look = {
    description: 'Looks around.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Look around.', fields: [] }),
    apply: () => done(null),
  };

  // The type refuses the name of another feature, so this one gets past it as untyped code does.
  const untyped = Object.fromEntries([['grantedWith', 'garden.look']]);

  const testHost = await startTestHost({
    features: [
      gardenKit.feature({ operations: { 'garden.look': gardenKit.operation(look) } }),
      shedKit.feature({ operations: { 'shed.look': shedKit.operation({ ...look, ...untyped }) } }),
    ],
  });

  const looked = await testHost.capability(['garden.look']).actByName('shed.look', {});

  expect(looked.kind).toBe('unreachable');
});

test.each([
  { broughtBy: null, reach: ['orchard.read', 'orchard.pick'] },
  { broughtBy: 'grove', reach: ['orchard.read'] },
])('it lets a grant cover an operation brought by $broughtBy as $reach', (scenario) => {
  const operation = buildStall({ name: 'orchard', words: ['read'] }).operations['orchard.read'];

  invariant(operation !== undefined, 'the stall has the operation');

  const plain = {
    feature: 'orchard',
    about: null,
    effects: [],
    outside: null,
    kernelImpact: null,
    storesResult: true,
  };

  const read = { ...plain, name: 'orchard.read', operation, broughtBy: null };

  const pick = {
    ...plain,
    name: 'orchard.pick',
    operation: { ...operation, grantedWith: 'orchard.read' as const },
    broughtBy: scenario.broughtBy,
  };

  const installed = new Map([read, pick].map((entry) => [entry.name, entry]));

  const covered = collectReach(
    { get: (name) => installed.get(name), values: () => [...installed.values()] },
    ['orchard.read'],
  );

  expect(covered).toStrictEqual(scenario.reach);
});
