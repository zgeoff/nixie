import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { refuse } from '../authoring/refuse.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

interface GardenTables {
  readonly garden_labels: { label_id: string };
}

async function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { label: { shortIDPrefix: 'l' } },
    migrations: [
      {
        name: 'create-labels',
        up: (db) =>
          db.schema
            .createTable('garden_labels')
            .addColumn('label_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const labels = kit.projection({
    name: 'labels',
    version: '1',
    kinds: ['garden.label-written'],
    reset: async (db) => {
      await db.deleteFrom('garden_labels').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('garden_labels').values({ label_id: event.subject.id }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_labels').where('label_id', '=', event.subject.id).execute();
    },
  });

  const shape = {
    input: z.object({ text: z.string() }),
    output: z.object({ labelID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Write a plant label.', fields: [] }),
  };

  const full = kit.operation({
    ...shape,
    refusal: z.object({ bed: z.string() }),
    description: 'Writes a plant label in a bed that is always full.',
    apply: (_tx, input) => refuse({ bed: input.text }),
    describeRefusal: (refusal) => `The ${refusal.bed} bed has no room for another label.`,
  });

  const crowded = kit.operation({
    ...shape,
    refusal: z.object({ bed: z.string() }),
    description: 'Writes a plant label, then finds the bed full.',
    apply: async (tx, input) => {
      const subject = tx.newSubject('garden.label');

      await tx.append({ kind: 'garden.label-written', subject });

      return refuse({ bed: input.text });
    },
  });

  const muddled = kit.operation({
    ...shape,
    refusal: z.object({ bed: z.string() }),
    description: 'Writes a plant label in a full bed, and cannot say why.',
    apply: (_tx, input) => refuse({ bed: input.text }),
    describeRefusal: () => {
      throw new Error('the label is smudged');
    },
  });

  const garden = kit.feature({
    operations: {
      'garden.label': kit.operation({
        ...shape,
        description: 'Writes a plant label.',
        apply: async (tx) => {
          const subject = tx.newSubject('garden.label');

          await tx.append({ kind: 'garden.label-written', subject });

          return done({ labelID: subject.id });
        },
        isPrivate: (input) => input.text.startsWith('secret'),
      }),
      'garden.unsourced': kit.operation({
        ...shape,
        description: 'Writes a plant label that derives from nothing.',
        apply: async (tx) => {
          const subject = tx.newSubject('garden.label');

          await tx.append({ kind: 'garden.label-written', subject });

          return done({ labelID: subject.id });
        },
        sources: () => [],
      }),
      'garden.stray': kit.operation({
        ...shape,
        description: 'Writes a plant label that names a source it never touched.',
        apply: async (tx) => {
          const subject = tx.newSubject('garden.label');

          await tx.append({ kind: 'garden.label-written', subject });

          return done({ labelID: subject.id });
        },
        sources: () => [{ type: 'garden.label', id: 'elsewhere' }],
      }),
      'garden.crowded': crowded,
      'garden.full': full,
      'garden.muddled': muddled,
    },
    projections: [labels],
  });

  const testHost = await startTestHost({ features: [garden] });

  return {
    ...testHost,
    act: (operation: string, text: string) =>
      testHost.capability().actUnchecked(operation, { text }),
    readLabelCount: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_labels').select('label_id').execute();

        return rows.length;
      }),
    fingerprint: (value: string) =>
      testHost.write(garden, (tx) => Promise.resolve(tx.fingerprint(value))),
  };
}

test('#act names each subject the apply appended to as a source by default', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.label', 'tomato');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { labelID: expect.any(String) },
    sources: [{ type: 'garden.label', id: expect.any(String) }],
  });
});

test('#act keeps only the sources the operation names', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.unsourced', 'tomato');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { labelID: expect.any(String) },
    sources: [],
  });
});

test('#act fails an action that names a source it neither read nor wrote', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.stray', 'tomato');

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'a source the action neither read nor wrote: garden.label elsewhere',
  });
});

test('#act marks a result private when the operation says it is', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.label', 'secret tomato');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { labelID: expect.any(String) },
    sources: [{ type: 'garden.label', id: expect.any(String) }],
    isPrivate: true,
  });
});

test('#fingerprint gives the same text the same hex digest', async () => {
  const ctx = await setupTest();
  const first = await ctx.fingerprint('tomato');
  const second = await ctx.fingerprint('tomato');

  expect({ first, second }).toStrictEqual({
    first: expect.stringMatching(/^[0-9a-f]{64}$/u),
    second: first,
  });
});

test('#fingerprint gives different text a different digest', async () => {
  const ctx = await setupTest();
  const tomato = await ctx.fingerprint('tomato');
  const basil = await ctx.fingerprint('basil');

  expect(tomato).not.toBe(basil);
});

test('#fingerprint keeps texts that differ only in a lone surrogate apart', async () => {
  const ctx = await setupTest();
  const high = await ctx.fingerprint(String.fromCodePoint(0xd8_00));
  const low = await ctx.fingerprint(String.fromCodePoint(0xdc_00));

  expect(high).not.toBe(low);
});

test('#act records the sentence the operation gives for its refusal', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.full', 'herb');

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { bed: 'herb' },
    sentence: 'The herb bed has no room for another label.',
  });
});

test('#act settles a refusal with no sentence when its description throws', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.muddled', 'herb');

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { bed: 'herb' },
  });
});

test('#act rolls back what apply wrote before it refused, and keeps the refusal', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.crowded', 'herb');
  const labels = await ctx.readLabelCount();

  expect({ result, labels }).toStrictEqual({
    result: { kind: 'refused', actionID: expect.any(String), refusal: { bed: 'herb' } },
    labels: 0,
  });
});
