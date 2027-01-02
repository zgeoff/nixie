import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildSubjectsService } from '../../test-utils/build-subjects-service.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling } from '../../types.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';

async function setupTest() {
  const garden = buildTestGarden({ label: 'a bed' });
  const judged: PolicyInput[] = [];

  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const kind = input.operation === 'garden.plant' ? 'ask' : 'allow';

    return Promise.resolve({ kind, reason: { text: `ruled on ${input.operation}`, credits: [] } });
  };

  const assistant = { id: 'helper', label: 'Garden helper' };

  const host = await startTestHost({
    features: [garden],
    services: [buildSubjectsService('bench', ['session'])],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
    policy,
    authority: {
      questionAccess: (viewer, question) =>
        question.work === undefined || question.work.audience.includes(viewer)
          ? 'answer'
          : 'hidden',
    },
    startMs: 1_000_000,
  });

  return {
    judged,
    private: host.host.capability(assistant, ['garden.plant', 'kernel.questions'], {
      work: { caller: 'garden', requesterID: assistant.id, audience: [assistant.id] },
    }),
    capability: host.capability(),
    inSession: (id: string) =>
      host.host.capability(assistant, ['garden.plant', 'kernel.questions'], {
        cause: [{ type: 'bench.session', id }],
      }),
  };
}

test('it hides a private question from another actor even when they know its ID', async () => {
  const ctx = await setupTest();
  const asked = await ctx.private.act('garden.plant', { name: 'lilies' });

  invariant(asked.kind === 'asked');

  const listed = await ctx.capability.act('kernel.questions', { questionID: asked.questionID });

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  expect({
    listed: listed.kind === 'done' && listed.value,
    answered: answered.kind === 'done' && answered.value,
  }).toStrictEqual({
    listed: [],
    answered: { kind: 'unknown', questionID: asked.questionID },
  });
});

test('#kernel.questions lists the question an asked action raised', async () => {
  const ctx = await setupTest();
  const asked = await ctx.capability.act('garden.plant', { name: 'herbs' });

  invariant(asked.kind === 'asked', 'the policy asks before planting');

  const listed = await ctx.capability.act('kernel.questions', { state: 'open' });

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      {
        id: asked.questionID,
        shortID: asked.shortID,
        actionID: asked.actionID,
        operation: 'garden.plant',
        actorID: 'owner',
        cause: [],
        reason: {
          kind: 'ruling',
          reason: { text: 'ruled on garden.plant', credits: [] },
          sendID: null,
        },
        choices: expect.any(Array),
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Plant a bed named herbs.',
            fields: [{ label: 'Name', value: 'herbs', edit: { path: ['name'], kind: 'text' } }],
          },
          version: expect.any(String),
        },
        raisedAtMs: 1_000_000,
        askedAtMs: 1_000_000,
        expiry: null,
        laterUntilMs: null,
        state: { kind: 'open' },
      },
    ],
    sources: [],
  });
});

test('#kernel.questions leaves out questions in another state', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.plant', { name: 'herbs' });

  const listed = await ctx.capability.act('kernel.questions', { state: 'answered' });

  const value = listed.kind === 'done' ? listed.value : null;

  expect(value).toStrictEqual([]);
});

test('#kernel.questions is judged by the policy like any other operation', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('kernel.questions', {});

  expect(ctx.judged.map((input) => [input.operation, input.check.kind])).toStrictEqual([
    ['kernel.questions', 'new'],
    ['kernel.questions', 'new'],
  ]);
});

test('#proposals_list shows waiting cards from every asker with their tool and time seen', async () => {
  const ctx = await setupTest();
  const ownerCard = await ctx.capability.act('garden.plant', { name: 'herbs' });
  const otherCard = await ctx.inSession('pots').act('garden.plant', { name: 'sorrel' });
  const closed = await ctx.inSession('seeds').act('garden.plant', { name: 'beets' });

  invariant(
    ownerCard.kind === 'asked' && otherCard.kind === 'asked' && closed.kind === 'asked',
    'all three actions require a question',
  );

  await ctx.capability.act('kernel.mark-seen', { questionID: otherCard.questionID });

  await ctx.capability.act('kernel.answer', {
    questionID: closed.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const found = await ctx.inSession('garden').act('kernel.questions', {});
  const client = await ctx.capability.act('kernel.questions', {});

  invariant(found.kind === 'done' && client.kind === 'done', 'the two views return cards');

  expect({
    tool: found.value.map((card) => ({
      shortID: card.shortID,
      tool: card.tool,
      actorID: card.actorID,
      seenAtMs: card.seenAtMs,
    })),
    client: client.value.map((card) => ({
      shortID: card.shortID,
      state: card.state.kind,
      tool: card.tool,
    })),
  }).toStrictEqual({
    tool: [
      { shortID: ownerCard.shortID, tool: 'garden_plant', actorID: 'owner', seenAtMs: null },
      { shortID: otherCard.shortID, tool: 'garden_plant', actorID: 'helper', seenAtMs: 1_000_000 },
    ],
    client: [
      { shortID: ownerCard.shortID, state: 'open', tool: undefined },
      { shortID: otherCard.shortID, state: 'open', tool: undefined },
      { shortID: closed.shortID, state: 'answered', tool: undefined },
    ],
  });
});

test('#proposals_list filters by actor across threads and by tool', async () => {
  const ctx = await setupTest();

  const caller = ctx.inSession('pots');

  const own = await caller.act('garden.plant', { name: 'thyme' });
  const otherThread = await ctx.inSession('seeds').act('garden.plant', { name: 'basil' });
  const otherActor = await ctx.capability.act('garden.plant', { name: 'mint' });

  invariant(
    own.kind === 'asked' && otherThread.kind === 'asked' && otherActor.kind === 'asked',
    'each planting has a waiting card',
  );

  const listed = await caller.act('kernel.questions', { by: 'me', tool: 'garden_plant' });
  const others = await caller.act('kernel.questions', { by: 'others', tool: 'garden_plant' });
  const missing = await caller.act('kernel.questions', { tool: 'garden_water' });

  invariant(
    listed.kind === 'done' && others.kind === 'done' && missing.kind === 'done',
    'the filters return cards',
  );

  expect({
    mine: listed.value.map((proposal) => proposal.shortID),
    others: others.value.map((proposal) => proposal.shortID),
    missing: missing.value,
  }).toStrictEqual({
    mine: [own.shortID, otherThread.shortID],
    others: [otherActor.shortID],
    missing: [],
  });
});
