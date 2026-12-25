import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const destinations = [{ kind: 'host', id: 'orchard.test' }];
  const notes = z.array(z.string());

  const kit = defineFeature<object>()({
    name: 'orchard',
    subjects: { tree: { shortIDPrefix: 'tre', forget: 'plain' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants a tree.',
    input: z.object({ row: z.string(), name: z.string(), notes }),
    content: ['name', 'notes'],
    output: z.null(),
    impact: () => impact,
    describe: (input) => ({ sentence: `Plant ${input.name}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const prune = kit.operation({
    description: 'Prunes a tree.',
    input: z.object({
      name: z.string().trim(),
      branches: z.number(),
      why: z.string().default('It is winter'),
    }),
    output: z.null(),
    impact: () => impact,
    describe: () => ({ sentence: 'Prune a tree.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const label = kit.operation({
    description: 'Labels a tree, with a line of its card kept private.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => impact,
    describe: (input) => ({
      sentence: 'Label a tree.',
      fields: [{ label: 'Text', value: input.text, isPrivate: true }],
    }),
    apply: () => Promise.resolve(done(null)),
  });

  const hide = kit.operation({
    description: 'Hides a gift in a tree, which may be private.',
    input: z.object({ gift: z.string(), isSecret: z.boolean() }),
    output: z.null(),
    impact: () => impact,
    describe: () => ({ sentence: 'Hide a gift.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
    isPrivate: (input) => input.isSecret,
  });

  const open = kit.operation({
    description: 'Opens the gate with its code.',
    input: z.object({ code: z.string() }),
    output: z.null(),
    secret: { input: ['code'] },
    impact: () => impact,
    describe: () => ({ sentence: 'Open the gate.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const visit = kit.operation({
    description: 'Reads the page of an orchard, and changes nothing.',
    input: z.object({ page: z.string() }),
    output: z.string(),
    impact: () => ({ ...impact, changesData: false, destinations, uses: [], price: 0 }),
    describe: () => ({ sentence: 'Visit an orchard.', fields: [] }),
    apply: (tx, input) => tx.send({ page: input.page }),
    send: {
      intent: z.object({ page: z.string() }),
      retry: { kind: 'never' },
      attempt: () => Promise.resolve('visited'),
      record: () => Promise.resolve(done('visited')),
    },
  });

  const order = kit.operation({
    description: 'Orders a tree, and answers once the orchard has.',
    input: z.object({ name: z.string() }),
    output: z.string(),
    impact: () => ({ ...impact, destinations, uses: [], price: 0 }),
    describe: () => ({ sentence: 'Order a tree.', fields: [] }),
    apply: (tx, input) => tx.send({ name: input.name }),
    send: {
      intent: z.object({ name: z.string() }),
      retry: { kind: 'never' },
      attempt: () => Promise.resolve('ordered'),
      record: () => Promise.resolve(done('ordered')),
    },
  });

  const testHost = await startTestHost({
    features: [
      kit.feature({
        operations: {
          'orchard.plant': plant,
          'orchard.prune': prune,
          'orchard.label': label,
          'orchard.hide': hide,
          'orchard.open': open,
          'orchard.visit': visit,
          'orchard.order': order,
        },
      }),
    ],
    workers: 'running',
    scrubText: (text) => text.replaceAll('violet-key', '[cut]'),
  });

  const you = testHost.capability();

  return {
    ...testHost,
    you,

    // Damages the clear fields of what the log keeps of the action's words, as a failing disk would.
    damageDescription: async () => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'kernel.action-described')
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.event_id);
    },

    // The words of what one action changed.
    readChanged: async (operation: string, input: unknown) => {
      const result = await you.actByName(operation, input, { waitForOutcomeMs: 1000 });

      invariant(result.kind === 'done', JSON.stringify(result));

      return result.changed;
    },
  };
}

test('it gives the content fields of what an action changed, and the same on a repeat', async () => {
  const ctx = await setupTest();

  const input = { row: 'row-7', name: 'Quince', notes: ['from Ines', 'needs a stake'] };

  const live = await ctx.you.act('orchard.plant', input, { once: 'plant-1' });
  const repeated = await ctx.you.act('orchard.plant', input, { once: 'plant-1' });

  const expected = {
    kind: 'done' as const,
    actionID: expect.any(String),
    value: null,
    sources: [],
    changed: 'Quince\nfrom Ines\nneeds a stake',
  };

  expect({ live, repeated }).toStrictEqual({ live: expected, repeated: live });
});

test('it leaves the words out of a later read of the result', async () => {
  const ctx = await setupTest();

  const live = await ctx.you.act('orchard.prune', {
    name: 'Quince',
    branches: 3,
    why: 'It is winter',
  });

  invariant(live.kind === 'done', live.kind);

  const read = await ctx.you.act('kernel.result', { actionID: live.actionID });

  expect(read).toMatchObject({
    value: { result: { kind: 'done', actionID: live.actionID, value: null, sources: [] } },
  });

  expect(read).not.toHaveProperty('value.result.changed');
});

test('it still gives the result, with no words, once the description of the action is damaged', async () => {
  const ctx = await setupTest();

  const input = { name: 'Quince', branches: 3, why: 'It is winter' };

  await ctx.you.act('orchard.prune', input, { once: 'prune-1' });
  await ctx.damageDescription();

  const repeated = await ctx.you.act('orchard.prune', input, { once: 'prune-1' });

  expect(repeated).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [],
  });
});

test('it keeps no copy of the words in the record of the result', async () => {
  const ctx = await setupTest();

  await ctx.you.act('orchard.plant', { row: 'row-7', name: 'Quince', notes: [] });

  const settled = await ctx.readKindPayloads('kernel.action-settled');

  expect(JSON.stringify(settled)).not.toInclude('Quince');
});

test('it gives every text that the schema made of the input when the operation names no content field', async () => {
  const ctx = await setupTest();
  const changed = await ctx.readChanged('orchard.prune', { name: '  Quince ', branches: 3 });

  expect(changed).toBe('Quince\nIt is winter');
});

test('it cuts a secret nixie knows out of the words', async () => {
  const ctx = await setupTest();

  const changed = await ctx.readChanged('orchard.prune', {
    name: 'Quince',
    branches: 3,
    why: 'try violet-key',
  });

  expect(changed).toBe('Quince\ntry [cut]');
});

test('it gives the words of an action whose answer came with its send', async () => {
  const ctx = await setupTest();
  const result = await ctx.you.act('orchard.order', { name: 'Quince' }, { waitForOutcomeMs: 1000 });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 'ordered',
    sources: [],
    changed: 'Quince',
  });
});

test.each([
  { name: 'changes no data', operation: 'orchard.visit', input: { page: 'apples' } },
  { name: 'is private', operation: 'orchard.hide', input: { gift: 'a watch', isSecret: true } },
  { name: 'has a private line', operation: 'orchard.label', input: { text: 'a watch' } },
  { name: 'takes a secret', operation: 'orchard.open', input: { code: '4821' } },
])('it gives no words for an action that $name', async (row) => {
  const ctx = await setupTest();
  const result = await ctx.you.actByName(row.operation, row.input, { waitForOutcomeMs: 1000 });

  expect(result).toMatchObject({ kind: 'done' });
  expect(result).not.toHaveProperty('changed');
});

test('it gives the words of an action that may be private and was not', async () => {
  const ctx = await setupTest();
  const changed = await ctx.readChanged('orchard.hide', { gift: 'a watch', isSecret: false });

  expect(changed).toBe('a watch');
});
