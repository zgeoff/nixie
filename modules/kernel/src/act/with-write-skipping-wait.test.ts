import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestMail } from '../kernel-ops/test-utils/build-test-mail.ts';
import type { MailIntent } from '../kernel-ops/test-utils/build-test-mail.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput } from '../types.ts';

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

  // The waits each step makes: a step named here waits once for the next turn of the event loop,
  // as one that fetched would, and a hung step never finishes.
  const waits = { apply: 'none', impactAtCommit: false, policyAt: 'none', hook: false };
  const impactCalls = { count: 0 };

  const waitOutside = () =>
    waits.apply === 'hung'
      ? new Promise<void>(() => {})
      : new Promise<void>((resolve) => {
          setImmediate(resolve);
        });

  const label = kit.operation({
    description: 'Writes a plant label.',
    input: z.object({ text: z.string() }),
    output: z.object({ labelID: z.string() }),
    impact: async () => {
      impactCalls.count += 1;

      if (waits.impactAtCommit && impactCalls.count > 1) {
        await waitOutside();
      }

      return { changesData: true, undoable: true, destinations: [], widensAccess: false };
    },
    describe: () => ({ sentence: 'Write a plant label.', fields: [] }),
    apply: async (tx) => {
      const subject = tx.newSubject('garden.label');

      await tx.append({ kind: 'garden.label-written', subject });

      if (waits.apply !== 'none') {
        await waitOutside();
      }

      return done({ labelID: subject.id });
    },
  });

  const garden = kit.feature({ operations: { 'garden.label': label }, projections: [labels] });
  const delivered: MailIntent[] = [];
  const judged: PolicyInput[] = [];

  // A policy asks before a post, and allows the rest. On the check named in waits.policyAt, it
  // waits outside the database at its second look, which runs under the writer.
  const policy = async (_wired: unknown, input: PolicyInput) => {
    judged.push(input);

    const looks = judged.filter((each) => each.check.kind === input.check.kind).length;

    if (input.check.kind === waits.policyAt && (looks > 1 || input.check.kind === 'attempt')) {
      await waitOutside();
    }

    const isHeldPost =
      (input.operation === 'mail.post' || (waits.hook && input.operation === 'garden.label')) &&
      input.check.kind === 'new';

    return { kind: isHeldPost ? 'ask' : 'allow', reason: { text: 'ruled', credits: [] } } as const;
  };

  const testHost = await startTestHost({
    features: [garden, buildTestMail(delivered)],
    policy,
    onAnswered: async () => {
      if (waits.hook) {
        await waitOutside();
      }
    },
  });

  const capability = testHost.capability();

  return {
    ...testHost,
    waits,
    delivered,
    judged,
    act: (operation: 'garden.label', text: string) => capability.act(operation, { text }),
    askToPost: () => capability.act('mail.post', { to: 'ana@example.test', text: 'hello' }),
    approveOpen: async () => {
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
    readLabelCount: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_labels').select('label_id').execute();

        return rows.length;
      }),
  };
}

test.each(['turn', 'hung'])(
  '#act fails an action whose apply waits outside the database (%s), and keeps none of its writes',
  async (wait) => {
    const ctx = await setupTest();

    ctx.waits.apply = wait;

    const result = await ctx.act('garden.label', 'tomato');
    const count = await ctx.readLabelCount();

    expect({ result, count }).toStrictEqual({
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason:
          'the work of garden.label waited on something outside the database, such as a timer or a fetch',
      },
      count: 0,
    });
  },
);

test('#act frees the writer when an apply hangs outside the database', async () => {
  const ctx = await setupTest();

  ctx.waits.apply = 'hung';

  await ctx.act('garden.label', 'tomato');

  ctx.waits.apply = 'none';

  const result = await ctx.act('garden.label', 'basil');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { labelID: expect.any(String) },
    sources: [{ type: 'garden.label', id: expect.any(String) }],
    changed: 'basil',
  });
});

test('#act denies an action whose policy waits outside the database at the commit check', async () => {
  const ctx = await setupTest();

  ctx.waits.policyAt = 'new';

  const result = await ctx.act('garden.label', 'tomato');
  const count = await ctx.readLabelCount();

  expect({ result, count }).toStrictEqual({
    result: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: {
        text: 'the rules waited on something outside the database, so they could not decide at the commit check',
        credits: [],
      },
    },
    count: 0,
  });
});

test('#act fails an action whose impact waits outside the database at the commit check', async () => {
  const ctx = await setupTest();

  ctx.waits.impactAtCommit = true;

  const result = await ctx.act('garden.label', 'tomato');

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'the impact of garden.label waited on something outside the database',
  });
});

test('#kernel.answer denies an approved action whose policy waits outside the database at the commit check', async () => {
  const ctx = await setupTest();

  await ctx.askToPost();

  ctx.waits.policyAt = 'answer';

  const answered = await ctx.approveOpen();

  expect({ answered, delivered: ctx.delivered }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'denied',
          actionID: expect.any(String),
          reason: {
            text: 'the rules waited on something outside the database, so they could not decide at the commit check',
            credits: [],
          },
        },
      },
      sources: [
        { type: 'kernel.question', id: expect.any(String) },
        { type: 'kernel.action', id: expect.any(String) },
      ],
    },
    delivered: [],
  });
});

test('#answer keeps an approval whose hook and apply each wait outside the database, and fails the action', async () => {
  const ctx = await setupTest();

  ctx.waits.hook = true;
  ctx.waits.apply = 'turn';

  await ctx.act('garden.label', 'tomato');

  const answered = await ctx.approveOpen();
  const count = await ctx.readLabelCount();

  expect({ answered, count }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'failed',
          actionID: expect.any(String),
          reason:
            'the work of garden.label waited on something outside the database, such as a timer or a fetch',
        },
      },
      sources: expect.any(Array),
    },
    count: 0,
  });
});
