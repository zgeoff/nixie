import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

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
