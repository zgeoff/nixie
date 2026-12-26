import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { key: { shortIDPrefix: 'key', forget: 'plain' } },
    migrations: [],
  });

  const shown = { isOpen: (): boolean => true };

  const parts = {
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Use the shed.', fields: [] }),
    apply: () => done(null),
  };

  const shed = kit.feature({
    about: 'Your shed',
    operations: {
      'shed.look': kit.operation({ ...parts, description: 'Looks into the shed.' }),
      'shed.sweep': kit.operation({
        ...parts,
        description: 'Sweeps the shed.',
        isOffered: () => shown.isOpen(),
      }),
    },
  });

  const testHost = await startTestHost({ features: [shed] });

  const you = testHost.capability(['shed.look', 'shed.sweep']);

  return {
    shown,
    you,
    readOffered: async () => {
      const offered = await testHost.host.readPorts((wired) => you.listOffered(wired));

      return offered.map((listing) => listing.operation);
    },
  };
}

test('it shows an operation while its feature says so, and hides it otherwise', async () => {
  const ctx = await setupTest();
  const open = await ctx.readOffered();

  ctx.shown.isOpen = () => false;

  const closed = await ctx.readOffered();

  expect({ open, closed }).toStrictEqual({
    open: ['shed.look', 'shed.sweep'],
    closed: ['shed.look'],
  });
});

test('it shows an operation that fails to say', async () => {
  const ctx = await setupTest();

  ctx.shown.isOpen = () => {
    throw new Error('the padlock is stuck');
  };

  const offered = await ctx.readOffered();

  expect(offered).toStrictEqual(['shed.look', 'shed.sweep']);
});

test('it still runs a hidden operation that is asked for by name, and finds its listing', async () => {
  const ctx = await setupTest();

  ctx.shown.isOpen = () => false;

  const swept = await ctx.you.act('shed.sweep', {});

  const byTool = ctx.you.findListing('shed_sweep');

  expect({ kind: swept.kind, operation: byTool?.operation, group: byTool?.group }).toStrictEqual({
    kind: 'done',
    operation: 'shed.sweep',
    group: { name: 'shed', about: 'Your shed' },
  });
});
