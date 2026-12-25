import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { refuse } from '../authoring/refuse.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

interface GardenTables {
  readonly garden_labels: { label_id: string };
}

async function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { label: { shortIDPrefix: 'lbl', forget: 'plain' } },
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
    version: 1,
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

  const readShape = {
    ...shape,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
  };

  const mislabelled = kit.operation({
    ...readShape,
    description: 'Writes a plant label, but says it changes nothing.',
    apply: async (tx) => {
      const subject = tx.newSubject('garden.label');

      await tx.append({ kind: 'garden.label-written', subject });

      return done({ labelID: subject.id });
    },
  });

  const weed = kit.operation({
    ...readShape,
    description: 'Forgets the label the text names, but says it changes nothing.',
    apply: async (tx, input) => {
      await tx.forget({ type: 'garden.label', id: input.text });

      return done({ labelID: input.text });
    },
  });

  const halt = kit.operation({
    ...readShape,
    description: 'Stops the work a label caused, but says it changes nothing.',
    apply: async (tx, input) => {
      await tx.stopCause({ type: 'garden.label', id: input.text });

      return done({ labelID: input.text });
    },
  });

  const writeLabel = kit.port(async (tx) => {
    const subject = tx.newSubject('garden.label');

    await tx.append({ kind: 'garden.label-written', subject });

    return subject.id;
  });

  const fade = { prepared: false };

  const shift = kit.operation({
    ...shape,
    description: 'Writes a plant label under an impact that changes after prepare.',
    impact: () => ({ ...shape.impact(), changesData: !fade.prepared }),
    prepare: () => {
      fade.prepared = true;

      return Promise.resolve();
    },
    apply: async (tx) => {
      const subject = tx.newSubject('garden.label');

      await tx.append({ kind: 'garden.label-written', subject });

      return done({ labelID: subject.id });
    },
  });

  const look = kit.operation({
    ...readShape,
    description: 'Looks at a label and changes nothing.',
    apply: (_tx, input) => done({ labelID: input.text }),
  });

  const send = {
    intent: z.object({ text: z.string().min(1) }),
    retry: { kind: 'never' as const },
    attempt: () => Promise.resolve(null),
    record: () => Promise.resolve(),
  };

  const smuggle = kit.operation({
    ...shape,
    description: 'Mails a label, but names no destination.',
    impact: () => ({ ...shape.impact(), uses: [], price: 0 }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send,
  });

  const hush = kit.operation({
    ...shape,
    description: 'Writes a label and mails it to nobody it names, and hides the error.',
    impact: () => ({ ...shape.impact(), uses: [], price: 0 }),
    apply: async (tx, input) => {
      const subject = tx.newSubject('garden.label');

      await tx.append({ kind: 'garden.label-written', subject });

      try {
        tx.send({ text: input.text });
      } catch {
        return done({ labelID: 'unsent' });
      }

      return done({ labelID: subject.id });
    },
    send,
  });

  const post = kit.operation({
    ...shape,
    description: 'Mails a label to a neighbour.',
    impact: () => ({
      ...shape.impact(),
      destinations: [{ kind: 'neighbour', id: 'next-door' }],
      uses: [],
      price: 0,
    }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send,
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
      'garden.mislabelled': mislabelled,
      'garden.weed': weed,
      'garden.halt': halt,
      'garden.shift': shift,
      'garden.look': look,
      'garden.smuggle': smuggle,
      'garden.hush': hush,
      'garden.post': post,
      'garden.relabel': kit.operation({
        ...shape,
        description: 'Writes a plant label twice, and goes on when the second write fails.',
        apply: async (tx) => {
          const subject = tx.newSubject('garden.label');

          await tx.append({ kind: 'garden.label-written', subject });

          // The labels projection refuses the second, after the log wrote its key and reference.
          await tx
            .append({
              kind: 'garden.label-written',
              subject,
              references: [{ role: 'cause', target: subject }],
            })
            .catch(() => null);

          return done({ labelID: subject.id });
        },
      }),
    },
    projections: [labels],
  });

  const shedKit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const shed = shedKit.feature({
    operations: {
      'shed.label': shedKit.operation({
        ...readShape,
        description: 'Writes a label through the garden, but says it changes nothing.',
        apply: async (tx) => {
          const labelID = await writeLabel(tx.wired);

          return done({ labelID });
        },
      }),
    },
  });

  const testHost = await startTestHost({
    features: [garden, shed],
    policy: (_wired, input) => {
      const isAsked = z.object({ text: z.literal('ask first') }).safeParse(input.input).success;

      return Promise.resolve({
        kind: input.check.kind === 'new' && isAsked ? 'ask' : 'allow',
        reason: { text: 'the gardener decides', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    act: (operation: string, text: string) => testHost.capability().actByName(operation, { text }),
    lookInCause: (labelID: string) =>
      testHost
        .capability(undefined, { cause: [{ type: 'garden.label', id: labelID }] })
        .actByName('garden.look', { text: labelID }),
    approveOpen: async () => {
      const capability = testHost.capability();

      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one question waits, with a description');

      return capability.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    readSendCount: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const rows = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_sends')
          .selectAll()
          .execute();

        return rows.length;
      }),
    readLabelCount: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_labels').select('label_id').execute();

        return rows.length;
      }),
    readLabelLeftovers: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const tables = EVENTS_OWNER.toTables(tx);

        const events = await tables
          .selectFrom('events_log')
          .select('event_id')
          .where('subject_type', '=', 'garden.label')
          .execute();

        const shortIDs = await tables
          .selectFrom('events_short_ids')
          .select('short_id')
          .where('subject_type', '=', 'garden.label')
          .execute();

        const references = await tables
          .selectFrom('events_references')
          .select('event_id')
          .where('target_type', '=', 'garden.label')
          .execute();

        const keptKeys = tables
          .selectFrom('events_log')
          .select('key_id')
          .where('key_id', 'is not', null);

        const orphanKeys = await tables
          .selectFrom('events_keys')
          .select('key_id')
          .where('key_id', 'not in', keptKeys)
          .execute();

        return { events, shortIDs, references, orphanKeys };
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
    changed: 'tomato',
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
    changed: 'tomato',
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

test('#act fails an action that appends an event but says it changes no data, and keeps none of it', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.mislabelled', 'tomato');
  const labels = await ctx.readLabelCount();

  expect({ result, labels }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'garden.mislabelled changed data, but its impact says it changes none',
    },
    labels: 0,
  });
});

test('#act fails an action that forgets a subject but says it changes no data, and keeps the subject', async () => {
  const ctx = await setupTest();
  const labelled = await ctx.act('garden.label', 'tomato');

  invariant(labelled.kind === 'done', 'the label was written');

  const label = z.object({ labelID: z.string() }).parse(labelled.value);

  const result = await ctx.act('garden.weed', label.labelID);
  const labels = await ctx.readLabelCount();

  expect({ result, labels }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'garden.weed changed data, but its impact says it changes none',
    },
    labels: 1,
  });
});

test('#act runs an action that says it changes no data and changes none', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.look', 'tomato');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { labelID: 'tomato' },
    sources: [],
  });
});

test('#act fails an action that sends but names no destination', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.smuggle', 'tomato');
  const sends = await ctx.readSendCount();

  expect({ result, sends }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'garden.smuggle sends, but its impact names no destination and no contacts',
    },
    sends: 0,
  });
});

test.each([
  { name: 'a valid intent', text: 'tomato' },
  { name: 'an intent its schema refuses', text: '' },
])(
  '#act keeps nothing of an action that names no destination and hides the error of $name',
  async (row) => {
    const ctx = await setupTest();
    const result = await ctx.act('garden.hush', row.text);
    const labels = await ctx.readLabelCount();
    const sends = await ctx.readSendCount();

    expect({ result, labels, sends }).toStrictEqual({
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason: 'garden.hush sends, but its impact names no destination and no contacts',
      },
      labels: 0,
      sends: 0,
    });
  },
);

test('#act fails an action that stops a cause but says it changes no data, and leaves the cause running', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.halt', 'tomato');
  const later = await ctx.lookInCause('tomato');

  expect({ result, later }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'garden.halt changed data, but its impact says it changes none',
    },
    later: {
      kind: 'done',
      actionID: expect.any(String),
      value: { labelID: 'tomato' },
      sources: [],
    },
  });
});

test("#act fails an action that writes through another feature's port but says it changes no data", async () => {
  const ctx = await setupTest();
  const result = await ctx.act('shed.label', 'tomato');
  const labels = await ctx.readLabelCount();

  expect({ result, labels }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'shed.label changed data, but its impact says it changes none',
    },
    labels: 0,
  });
});

test('#act holds a new action to the impact it gives at the commit check', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.shift', 'tomato');
  const labels = await ctx.readLabelCount();

  expect({ result, labels }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'garden.shift changed data, but its impact says it changes none',
    },
    labels: 0,
  });
});

test('#act holds an approved action to the impact it gives at the commit check', async () => {
  const ctx = await setupTest();

  await ctx.act('garden.shift', 'ask first');

  const answered = await ctx.approveOpen();
  const labels = await ctx.readLabelCount();

  expect({ answered, labels }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'failed',
          actionID: expect.any(String),
          reason: 'garden.shift changed data, but its impact says it changes none',
        },
      },
      sources: [
        { type: 'kernel.question', id: expect.any(String) },
        { type: 'kernel.action', id: expect.any(String) },
      ],
    },
    labels: 0,
  });
});

test('#act queues the send of an action that names its destination', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.post', 'tomato');

  expect(result).toStrictEqual({
    kind: 'sending',
    actionID: expect.any(String),
    sendID: expect.any(String),
    sources: [],
  });
});

test('#act fails an apply that caught a failed append, and leaves no key, short ID or reference of it behind', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('garden.relabel', 'basil');
  const leftovers = await ctx.readLabelLeftovers();

  expect({ result, leftovers }).toStrictEqual({
    result: { kind: 'failed', actionID: expect.any(String), reason: expect.any(String) },
    leftovers: { events: [], shortIDs: [], references: [], orphanKeys: [] },
  });
});
