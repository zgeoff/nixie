import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Actor, SubjectRef } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import { findAskingThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTasks } from '../work/create-tasks.ts';
import { buildMockTasksOptions } from '../work/test-utils/build-mock-tasks-options.ts';

// A chat proposes to plant peas, then starts a check without naming its tools. The check proposes to
// plant beans, then asks its own model tool what waits.
async function setupTest(options: { readonly hasNoPort?: boolean } = {}) {
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const chat: readonly SubjectRef[] = [{ type: 'threads.thread', id: 'talk' }];

  // How the listing shows a proposal of the caller's own.
  const waiting = {
    shortID: expect.any(String),
    tool: 'garden_plant',
    task: null,
    state: 'pending',
    lapsesAt: null,
    seen: 'not seen yet',
  };

  // The threads that may inspect every task's proposals, as a grant of yours would say.
  const inspectors = new Set<string>();

  const distribution = await startTestDistribution((given) => {
    const tasks = createTasks(
      buildMockTasksOptions({
        threadID: given.threadID,
        toToolName: (operation) => operation.replace('.', '_'),
        isOwner: (actor) => actor.id === given.owner.id,
        ...(options.hasNoPort === true
          ? {}
          : {
              mayInspectProposals: (_wired, caller) => {
                const threadID = findAskingThread(caller.cause);

                return Promise.resolve(threadID !== null && inspectors.has(threadID));
              },
            }),
      }),
    );

    const kit = defineFeature<Record<string, never>>()({
      name: 'garden',
      subjects: {},
      migrations: [],
    });

    const seedInput = z.object({ seed: z.string() });

    const garden = kit.feature({
      operations: {
        'garden.plant': kit.operation({
          description: 'Plants a seed.',
          input: seedInput,
          output: z.null(),
          impact: () => ({
            changesData: true,
            undoable: true,
            destinations: [],
            widensAccess: false,
          }),
          describe: (input) => ({ sentence: `Plant ${input.seed}.`, fields: [] }),
          apply: () => done(null),
        }),
      },
    });

    // The helper gives each thread every operation, and these 2 share the tool name of
    // tasks.message.
    const { 'tasks.post': _post, 'tasks.send': _send, ...operations } = tasks.feature.operations;

    return { features: [{ ...tasks.feature, operations }, garden] as const };
  });

  const callAs = (actor: Actor, cause: readonly SubjectRef[]) =>
    distribution.kernel.host.capability(
      actor,
      ['garden.plant', 'tasks.create', 'tasks.questions', 'kernel.withdraw'],
      { cause },
    );

  distribution.hold('garden.plant');

  await callAs(assistant, chat).actByName('garden.plant', { seed: 'peas' });

  await distribution.model.reply(
    { toolUses: [{ name: 'garden_plant', input: { seed: 'beans' } }] },
    { toolUses: [{ name: 'proposals_list', input: {} }] },
    { text: 'I asked.' },
  );

  await callAs(assistant, chat).actByName('tasks.create', { name: 'Beans', brief: 'Sow beans.' });

  await distribution.advanceTo(1000);

  const activity = await distribution.kernel.capability().act('kernel.activity', {});

  invariant(activity.kind === 'done', `the activity reads, got ${activity.kind}`);

  const listing = activity.value.records.find((record) => record.operation === 'tasks.questions');

  invariant(listing !== undefined, 'the check listed its proposals');

  const listedByModel = await distribution.kernel
    .capability()
    .act('kernel.result', { actionID: listing.id });

  invariant(listedByModel.kind === 'done', `the result reads, got ${listedByModel.kind}`);

  return {
    distribution,
    inspectors,
    assistant,
    chat,
    owner: { id: 'owner', label: 'Owner' },
    peas: { ...waiting, sentence: 'Plant peas.' },
    beans: { ...waiting, sentence: 'Plant beans.' },
    listedByModel: listedByModel.value.result,

    // The cause of the check's own calls.
    check: listing.cause,
    list: async (actor: Actor, cause: readonly SubjectRef[], input: object = {}) => {
      const listed = await callAs(actor, cause).actByName('tasks.questions', input);

      invariant(listed.kind === 'done', `the listing ran, got ${listed.kind}`);

      return listed.value;
    },
    withdraw: (cause: readonly SubjectRef[], proposalID: string) =>
      callAs(assistant, cause).actByName('kernel.withdraw', { proposalID }),
    readShortIDs: async () => {
      const open = await distribution.kernel
        .capability()
        .act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', `the questions read, got ${open.kind}`);

      const bySentence = new Map(
        open.value.map((question) => [
          question.description.kind === 'drawn' ? question.description.value.sentence : '',
          question.shortID,
        ]),
      );

      const peas = bySentence.get('Plant peas.');
      const beans = bySentence.get('Plant beans.');

      return { peas, beans };
    },
  };
}

test('it lists to a chat and to the check it started only what each proposed', async () => {
  const ctx = await setupTest();
  const chat = await ctx.list(ctx.assistant, ctx.chat);
  const check = await ctx.list(ctx.assistant, ctx.check);

  expect({ model: ctx.listedByModel, chat, check }).toStrictEqual({
    model: {
      kind: 'done',
      actionID: expect.any(String),
      value: { proposals: [ctx.beans] },
      sources: [],
    },
    chat: { proposals: [ctx.peas] },
    check: { proposals: [ctx.beans] },
  });
});

test("it lists a task's proposals too to a caller that may inspect it", async () => {
  const ctx = await setupTest();

  ctx.inspectors.add('talk');

  const all = await ctx.list(ctx.assistant, ctx.chat);
  const mine = await ctx.list(ctx.assistant, ctx.chat, { by: 'me' });
  const theirs = await ctx.list(ctx.assistant, ctx.chat, { by: 'tasks' });

  expect({ all, mine, theirs }).toStrictEqual({
    all: { proposals: [ctx.peas, { ...ctx.beans, task: 'Beans' }] },
    mine: { proposals: [ctx.peas] },
    theirs: { proposals: [{ ...ctx.beans, task: 'Beans' }] },
  });
});

test("it lists no other work's proposals without a port that allows it", async () => {
  const ctx = await setupTest({ hasNoPort: true });
  const listed = await ctx.list(ctx.assistant, ctx.chat);

  expect(listed).toStrictEqual({ proposals: [ctx.peas] });
});

test('it lists a proposal once to a caller that may inspect the task it made it in', async () => {
  const ctx = await setupTest();

  const threadID = findAskingThread(ctx.check);

  invariant(threadID !== null, 'the check ran on a thread');

  ctx.inspectors.add(threadID);

  const listed = await ctx.list(ctx.assistant, ctx.check);

  expect(listed).toStrictEqual({ proposals: [ctx.beans] });
});

test('it gives a later run of a task nothing that an earlier run proposed', async () => {
  const ctx = await setupTest();
  const ids = await ctx.readShortIDs();

  invariant(ids.beans !== undefined, 'the check proposed');

  // The same thread and task as the check, under a run of its own.
  const laterRun = ctx.check.map((subject) =>
    subject.type === 'tasks.run' ? { type: subject.type, id: 'a-later-run' } : subject,
  );

  const listed = await ctx.list(ctx.assistant, laterRun);
  const withdrawn = await ctx.withdraw(laterRun, ids.beans);

  expect(listed).toStrictEqual({ proposals: [] });
  expect(withdrawn).toMatchObject({ kind: 'refused', refusal: { code: 'not-yours' } });
});

test("it lets a chat that inspects a check's proposal not take it back", async () => {
  const ctx = await setupTest();

  ctx.inspectors.add('talk');

  const ids = await ctx.readShortIDs();

  invariant(ids.beans !== undefined, 'the check proposed');

  const withdrawn = await ctx.withdraw(ctx.chat, ids.beans);
  const after = await ctx.readShortIDs();

  expect(withdrawn).toMatchObject({ kind: 'refused', refusal: { code: 'not-yours' } });
  expect(after.beans).toBe(ids.beans);
});

test('it lets a check take back its own proposal, and not the one of the chat', async () => {
  const ctx = await setupTest();
  const ids = await ctx.readShortIDs();

  invariant(ids.peas !== undefined && ids.beans !== undefined, 'both proposals wait');

  const other = await ctx.withdraw(ctx.check, ids.peas);
  const own = await ctx.withdraw(ctx.check, ids.beans);
  const after = await ctx.readShortIDs();

  expect(other).toMatchObject({ kind: 'refused', refusal: { code: 'not-yours' } });

  expect({ own, after }).toStrictEqual({
    own: {
      kind: 'done',
      actionID: expect.any(String),
      value: { status: 'withdrawn' },
      sources: [],
      changed: ids.beans,
    },
    after: { peas: ids.peas, beans: undefined },
  });
});

test('it lists to a script what the work that started it proposed', async () => {
  const ctx = await setupTest();

  // A script runs on a thread of its own, which its cause names before what started it.
  const script = { type: 'threads.thread', id: 'scripts/one' };

  const ofChat = await ctx.list(ctx.assistant, [script, ...ctx.chat]);
  const ofCheck = await ctx.list(ctx.assistant, [script, ...ctx.check]);

  expect({ ofChat, ofCheck }).toStrictEqual({
    ofChat: { proposals: [ctx.peas] },
    ofCheck: { proposals: [ctx.beans] },
  });
});

test('it lists to you what the named thread asked, whoever proposed it', async () => {
  const ctx = await setupTest();
  const ofChat = await ctx.list(ctx.owner, ctx.chat);
  const ofCheck = await ctx.list(ctx.owner, ctx.check);
  const ofNone = await ctx.list(ctx.owner, []);

  expect({ ofChat, ofCheck, ofNone }).toStrictEqual({
    ofChat: { proposals: [ctx.peas] },
    ofCheck: { proposals: [ctx.beans] },
    ofNone: { proposals: [] },
  });
});

test('it lists the same to each caller after a restart', async () => {
  const ctx = await setupTest();

  await ctx.distribution.restart();

  const chat = await ctx.list(ctx.assistant, ctx.chat);
  const check = await ctx.list(ctx.assistant, ctx.check);
  const stranger = await ctx.list(ctx.assistant, [{ type: 'threads.thread', id: 'other' }]);

  expect({ chat, check, stranger }).toStrictEqual({
    chat: { proposals: [ctx.peas] },
    check: { proposals: [ctx.beans] },
    stranger: { proposals: [] },
  });
});
