import { expect, test } from 'bun:test';
import { seedDamagedClear } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Answer, PolicyInput, Ruling } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; name: string };
}

async function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .addColumn('name', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const prepared: string[] = [];
  const gates: PromiseWithResolvers<undefined>[] = [];
  const preparing: PromiseWithResolvers<undefined>[] = [];
  const view: { label: string; expiresAtMs: number | null } = { label: 'a bed', expiresAtMs: null };

  const plant = kit.operation({
    description: 'Plants a new bed.',
    input: z.object({ name: z.string().min(1) }),
    output: z.object({ bedID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: `Plant ${view.label} named ${input.name}.`,
      fields: [{ label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } }],
    }),
    prepare: async (input) => {
      prepared.push(input.name);
      preparing.shift()?.resolve(undefined);

      if (input.name === 'stony') {
        throw new Error('the soil is too stony');
      }

      await gates.shift()?.promise;
    },
    apply: async (tx, input) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.bed-planted',
        subject: bed,

        payload: { name: input.name },
      });

      return done({ bedID: bed.id });
    },
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-planted'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      const name = z.object({ name: z.string() }).parse(event.data).name;

      await db.insertInto('garden_beds').values({ bed_id: event.subject.id, name }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
    },
  });

  const tag = kit.operation({
    description: 'Plants a bed under a tag.',
    input: z.object({
      name: z
        .string()
        .min(1)
        .transform((name) => ({ tag: name })),
    }),
    output: z.object({ bedID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: `Plant a bed tagged ${input.name.tag}.`,
      fields: [{ label: 'Tag', value: input.name.tag, edit: { path: ['name'], kind: 'text' } }],
    }),
    apply: async (tx, input) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.bed-planted',
        subject: bed,

        payload: { name: input.name.tag },
      });

      return done({ bedID: bed.id });
    },
  });

  const dug: string[] = [];

  const dig = kit.operation({
    description: 'Digs a bed over.',
    input: z.object({ name: z.string().min(1) }),
    output: z.object({ dug: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Dig over ${input.name}.`, fields: [] }),
    apply: (_tx, input) => {
      dug.push(input.name);

      return Promise.reject(new Error('the spade broke'));
    },
  });

  const garden = kit.feature({
    operations: { 'garden.plant': plant, 'garden.tag': tag, 'garden.dig': dig },
    projections: [beds],
  });

  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    const asks = input.operation.startsWith('garden.') && input.check.kind === 'new';

    if (input.operation === 'kernel.answer' && input.actor.id === 'helper') {
      return Promise.resolve<Ruling>({
        kind: 'deny',
        reason: { text: 'only the owner answers', credits: [] },
      });
    }

    const thorny =
      input.check.kind === 'answer' &&
      JSON.stringify(input.input) === JSON.stringify({ name: 'thorny' });

    const prickly =
      input.check.kind === 'answer' &&
      JSON.stringify(input.input) === JSON.stringify({ name: 'prickly' });

    if (prickly) {
      return Promise.resolve<Ruling>({
        kind: 'ask',
        reason: { text: 'prickly beds need a second look', credits: [] },
      });
    }

    if (thorny) {
      return Promise.resolve<Ruling>({
        kind: 'deny',
        reason: { text: 'thorny beds need gloves', credits: [] },
      });
    }

    const expiry = view.expiresAtMs === null ? {} : { expiresAtMs: view.expiresAtMs };

    const ruling: Ruling = asks
      ? { kind: 'ask', reason: { text: 'ask before planting', credits: [] }, ...expiry }
      : { kind: 'allow', reason: { text: 'the owner approved', credits: [] } };

    return Promise.resolve(ruling);
  };

  const owner = { id: 'owner', label: 'Owner' };
  const helper = { id: 'helper', label: 'Helper' };

  const testHost = await startTestHost({
    features: [garden],
    policy,
    actors: [owner, helper],
    startMs: 1_000_000,
  });

  const capability = testHost.capability();

  const readQuestions = async () => {
    const listed = await capability.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', `kernel.questions answered ${listed.kind}`);

    return listed.value;
  };

  return {
    ...testHost,
    view,
    prepared,
    dug,
    answerAs: (reach: readonly ('kernel.answer' | 'garden.plant')[], answer: Answer) =>
      testHost.host.capability(helper, reach).actByName('kernel.answer', answer),
    readAnsweredSentences: async () => {
      const listed = await capability.act('kernel.questions', { state: 'answered' });

      invariant(listed.kind === 'done', `kernel.questions answered ${listed.kind}`);

      return listed.value.map((question) =>
        question.description.kind === 'drawn' ? question.description.value.sentence : null,
      );
    },
    holdNextPrepare: () => {
      const gate = Promise.withResolvers<undefined>();
      const started = Promise.withResolvers<undefined>();

      gates.push(gate);
      preparing.push(started);

      return {
        started: started.promise,
        release: () => {
          gate.resolve(undefined);
        },
      };
    },
    ask: async (
      name: string,
      operation: 'garden.plant' | 'garden.tag' | 'garden.dig' = 'garden.plant',
    ) => {
      const result = await capability.act(operation, { name });

      invariant(result.kind === 'asked', `the policy asks before planting, got ${result.kind}`);

      return result;
    },
    answer: async (answer: Answer) => {
      const answered = await capability.act('kernel.answer', answer);

      invariant(answered.kind === 'done', `kernel.answer answered ${answered.kind}`);

      return answered.value;
    },
    damageStart: async (actionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.started_event_id);
    },
    approveUnread: (questionID: Answer['questionID'], seenDescriptionVersion: string | null) =>
      capability.act('kernel.answer', { questionID, choice: 'approve', seenDescriptionVersion }),
    forgetAction: (actionID: string) =>
      capability.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    answerOnce: (answer: Answer) =>
      capability.act('kernel.answer', answer, { once: 'thread-1/call-1' }),
    readQuestions,
    readVersion: async (questionID: string) => {
      const listed = await readQuestions();

      const question = listed.find((item) => item.id === questionID);

      return question?.description.kind === 'drawn' ? question.description.version : null;
    },
    readBedNames: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_beds').select('name').orderBy('name').execute();

        return rows.map((row) => row.name);
      }),
  };
}

test('#kernel.answer settles an approval whose prepare failed as failed and closes its question, since prepare began', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('stony');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const open = await ctx.readQuestions();

  expect({ result, open: open.map((question) => question.id) }).toStrictEqual({
    result: {
      kind: 'answered',
      result: {
        kind: 'failed',
        actionID: asked.actionID,
        reason: 'prepare failed: the soil is too stony',
      },
    },
    open: [],
  });
});

test('#kernel.answer refuses to run an approved action whose record is damaged, and keeps its question open', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  await ctx.damageStart(asked.actionID);

  const answered = await ctx.approveUnread(asked.questionID, version);
  const open = await ctx.readQuestions();
  const beds = await ctx.readBedNames();

  expect({
    answered: answered.kind,
    open: open.map((question) => question.description.kind),
    beds,
  }).toStrictEqual({ answered: 'failed', open: ['failed'], beds: [] });
});

test('#kernel.answer answers closed to a rejection that lands while an approval prepares, and runs the approval', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  const hold = ctx.holdNextPrepare();

  const approving = ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  await hold.started;

  const rejected = await ctx.answer({
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  hold.release();

  const approved = await approving;
  const beds = await ctx.readBedNames();

  expect({ rejected, approved, beds }).toStrictEqual({
    rejected: {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'owner',
        choice: 'approve',
        atMs: 1_000_000,
        presence: null,
        answeredFrom: null,
      },
      result: {
        kind: 'asked',
        actionID: asked.actionID,
        questionID: asked.questionID,
        shortID: expect.any(String),
        reason: { text: 'ask before planting', credits: [] },
      },
    },
    approved: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: asked.actionID,
        value: { bedID: expect.any(String) },
        sources: [{ type: 'garden.bed', id: expect.any(String) }],
      },
    },
    beds: ['north'],
  });
});

test('#kernel.answer answers closed with the outcome to a second answer of an approved action', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  const approval = {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  };

  await ctx.answer(approval);

  const second = await ctx.answer(approval);

  expect(second).toStrictEqual({
    kind: 'closed',
    state: {
      kind: 'answered',
      byActorID: 'owner',
      choice: 'approve',
      atMs: 1_000_000,
      presence: null,
      answeredFrom: null,
    },
    result: {
      kind: 'done',
      actionID: asked.actionID,
      value: { bedID: expect.any(String) },
      sources: [{ type: 'garden.bed', id: expect.any(String) }],
    },
  });
});

test('#kernel.answer runs an approval with its edit at an editable field', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['name'], value: 'south' }],
  });

  const beds = await ctx.readBedNames();

  expect(beds).toStrictEqual(['south']);
});

test('#kernel.answer keeps the edit on the action and the original input as asked', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['name'], value: 'south' }],
  });

  const answered = await ctx.readKindPayloads('kernel.question-answered');
  const edited = await ctx.readKindPayloads('kernel.action-edited');
  const held = await ctx.readActionPayloads(asked.actionID);

  expect({ answered, edited, held: held.started }).toMatchObject({
    answered: [{ kind: 'present', payload: { contacts: [] } }],
    edited: [{ kind: 'present', payload: { input: { name: 'south' } } }],
    held: { kind: 'present', payload: { input: { name: 'north' } } },
  });
});

test('#kernel.answer keeps the question record after the action is forgotten', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['name'], value: 'south' }],
  });

  await ctx.forgetAction(asked.actionID);

  const raised = await ctx.readKindPayloads('kernel.question-raised');
  const answered = await ctx.readKindPayloads('kernel.question-answered');

  expect([...raised, ...answered].map((payload) => payload.kind)).toStrictEqual([
    'present',
    'present',
  ]);
});

test.each([
  {
    name: 'a value the operation schema refuses',
    edits: [{ path: ['name'], value: '' }],
    issues: [{ path: ['name'], message: expect.any(String), code: 'too_small' }],
  },
  {
    name: 'a field the description does not mark editable',
    edits: [{ path: ['depth'], value: 1 }],
    issues: [{ path: ['depth'], message: 'this field can not be edited' }],
  },
])(
  '#kernel.answer refuses an edit of $name, runs nothing and keeps the question open',
  async (row) => {
    const ctx = await setupTest();
    const asked = await ctx.ask('north');
    const version = await ctx.readVersion(asked.questionID);

    const result = await ctx.answer({
      questionID: asked.questionID,
      choice: 'approve',
      seenDescriptionVersion: version,
      edits: row.edits,
    });

    const beds = await ctx.readBedNames();
    const open = await ctx.readQuestions();

    expect({ result, beds, open: open.map((question) => question.id) }).toStrictEqual({
      result: { kind: 'invalid-edit', issues: row.issues },
      beds: [],
      open: [asked.questionID],
    });
  },
);

test('#kernel.answer answers closed as expired once the expiry worker has expired the question', async () => {
  const ctx = await setupTest();

  ctx.view.expiresAtMs = 1_500_000;

  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  ctx.clock.advance(500_000);

  await ctx.runWorker('kernel.due');

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const beds = await ctx.readBedNames();

  expect({ result, beds }).toStrictEqual({
    result: {
      kind: 'closed',
      state: { kind: 'expired', source: 'policy', atMs: 1_500_000 },
      result: { kind: 'expired', actionID: asked.actionID, source: 'policy' },
    },
    beds: [],
  });
});

test('#kernel.answer expires the question itself when an approval lands at the expiry before the worker runs', async () => {
  const ctx = await setupTest();

  ctx.view.expiresAtMs = 1_000_500;

  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  ctx.clock.advance(500);

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const beds = await ctx.readBedNames();

  expect({ result, beds }).toStrictEqual({
    result: {
      kind: 'closed',
      state: { kind: 'expired', source: 'policy', atMs: 1_000_500 },
      result: { kind: 'expired', actionID: asked.actionID, source: 'policy' },
    },
    beds: [],
  });
});

test('#kernel.answer runs an edited approval of an operation whose schema transforms its input', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north', 'garden.tag');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['name'], value: 'south' }],
  });

  const beds = await ctx.readBedNames();

  expect({ kind: result.kind, beds }).toStrictEqual({ kind: 'answered', beds: ['south'] });
});

test('#kernel.answer approves with the version read again after a stale reply', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const first = await ctx.readVersion(asked.questionID);

  ctx.view.label = 'a raised bed';

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: first,
  });

  const second = await ctx.readVersion(asked.questionID);

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: second,
  });

  const beds = await ctx.readBedNames();

  expect(beds).toStrictEqual(['north']);
});

test('#kernel.answer answers unreachable to a capability that does not reach it, and prepares nothing', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answerAs(['garden.plant'], {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const open = await ctx.readQuestions();

  expect({
    result,
    prepared: ctx.prepared,
    open: open.map((question) => question.id),
  }).toStrictEqual({
    result: { kind: 'unreachable', operation: 'kernel.answer' },
    prepared: [],
    open: [asked.questionID],
  });
});

test('#kernel.answer runs nothing for an answerer the policy denies, and leaves the question open', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answerAs(['kernel.answer'], {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const open = await ctx.readQuestions();

  expect({
    result: result.kind,
    prepared: ctx.prepared,
    beds: await ctx.readBedNames(),
    open: open.map((question) => question.id),
  }).toStrictEqual({ result: 'denied', prepared: [], beds: [], open: [asked.questionID] });
});

test('#kernel.answer keeps what an answered question showed after its action settles', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('north');
  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const sentences = await ctx.readAnsweredSentences();

  expect(sentences).toStrictEqual(['Plant a bed named north.']);
});

test('#kernel.answer returns the failure of an approved action that fails as it runs', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('east', 'garden.dig');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  expect(result).toStrictEqual({
    kind: 'answered',
    result: { kind: 'failed', actionID: asked.actionID, reason: 'the spade broke' },
  });
});

test('#kernel.answer answers a later approval of a failed action with its outcome, and never runs it again', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('east', 'garden.dig');
  const version = await ctx.readVersion(asked.questionID);

  const approval = {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  };

  await ctx.answer(approval);

  const second = await ctx.answer(approval);

  expect({ second, dug: ctx.dug }).toStrictEqual({
    second: {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'owner',
        choice: 'approve',
        atMs: 1_000_000,
        presence: null,
        answeredFrom: null,
      },
      result: { kind: 'failed', actionID: asked.actionID, reason: 'the spade broke' },
    },
    dug: ['east'],
  });
});

test('#answer applies an approval the policy asks about at the answer check', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('prickly');
  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  const open = await ctx.readQuestions();
  const beds = await ctx.readBedNames();

  expect({ kind: result.kind, open, beds }).toStrictEqual({
    kind: 'answered',
    open: [],
    beds: ['prickly'],
  });
});

test('#answer gives a repeat of an answer still running what the answer became, once it ends', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask('rose');
  const version = await ctx.readVersion(asked.questionID);

  const held = ctx.holdNextPrepare();

  const answer = {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  };

  const answering = ctx.answerOnce(answer);

  await held.started;

  const repeating = ctx.answerOnce(answer);

  held.release();

  const first = await answering;
  const repeat = await repeating;

  expect({ first: first.kind, repeat }).toStrictEqual({ first: 'done', repeat: first });
});
