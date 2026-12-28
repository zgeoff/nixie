import { expect, test } from 'bun:test';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { toTagged } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, QuestionID, Ruling } from '../../types.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';
import type { GardenView } from '../test-utils/build-test-garden.ts';
import { buildTestMail } from '../test-utils/build-test-mail.ts';
import type { MailIntent } from '../test-utils/build-test-mail.ts';

async function setupTest() {
  const view: GardenView = { label: 'a bed', impactActors: [] };
  const garden = buildTestGarden(view);
  const delivered: MailIntent[] = [];
  const judged: PolicyInput[] = [];

  const rulings: { answer: Ruling['kind']; plantAnswer: Ruling['kind'] } = {
    answer: 'allow',
    plantAnswer: 'allow',
  };

  // A plant or a post asks on its new check; each test sets the rulings for the answer and the
  // held action's later checks.
  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const reason = { text: `ruled on ${input.operation}`, credits: [] };
    const plantKind = input.check.kind === 'new' ? 'ask' : rulings.plantAnswer;
    const isHeld = input.operation === 'garden.plant' || input.operation === 'mail.post';
    const gardenKind = isHeld ? plantKind : 'allow';
    const kind = input.operation === 'kernel.answer' ? rulings.answer : gardenKind;

    return Promise.resolve({ kind, reason });
  };

  const owner = { id: 'owner', label: 'Owner' };
  const helper = { id: 'helper', label: 'Helper' };

  const host = await startTestHost({
    features: [garden, buildTestMail(delivered)],
    policy,
    startMs: 1_000_000,
    actors: [owner, helper],
  });

  const capability = host.capability();

  return {
    host,
    view,
    capability,
    judged,
    rulings,
    delivered,
    askToPost: async (to: string) => {
      const asked = await capability.act('mail.post', { to, text: 'hello' });

      invariant(asked.kind === 'asked', `the policy asks before posting, got ${asked.kind}`);

      const questions = await capability.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      return { asked, question, version: question.description.version };
    },
    readAllQuestions: async () => {
      const questions = await capability.act('kernel.questions', {});

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value.map((question) => [question.actionID, question.state.kind]);
    },
    askToPlant: async (name: string) => {
      const asked = await capability.act('garden.plant', { name });

      invariant(asked.kind === 'asked', `the policy asks before planting, got ${asked.kind}`);

      const questions = await capability.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      return { asked, question, version: question.description.version };
    },
    askToPlantAsHelper: async (name: string) => {
      const asked = await host.host
        .capability(helper, ['garden.plant'])
        .act('garden.plant', { name });

      invariant(asked.kind === 'asked', `the policy asks before planting, got ${asked.kind}`);

      const questions = await capability.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      return { asked, question, version: question.description.version };
    },
    restartWithoutGarden: () => host.restart([buildTestMail(delivered)]),
    damageHeldInput: async (actionID: string) => {
      const row = await host.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(host.store, row.started_event_id);

      return host.restart([buildTestGarden(view), buildTestMail(delivered)]);
    },
  };
}

test('#kernel.answer runs the approved action once and returns its result', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: held.asked.actionID,
        value: { bedID: expect.any(String), name: 'herbs' },
        sources: expect.any(Array),
      },
    },
    sources: [
      { type: 'kernel.question', id: held.question.id },
      { type: 'kernel.action', id: held.asked.actionID },
    ],
  });
});

test("#kernel.answer gives the held action's impact the actor that asked, at its check, its approval and its answer checks", async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlantAsHelper('herbs');

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  expect(ctx.view.impactActors).toStrictEqual(Array.from({ length: 9 }, () => 'helper'));
});

test('#kernel.answer judges the answer as new, then the answered action twice at its answer check', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.judged.length = 0;

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  expect(ctx.judged.map((input) => [input.operation, input.check.kind])).toStrictEqual([
    ['kernel.answer', 'new'],
    ['kernel.answer', 'new'],
    ['garden.plant', 'answer'],
    ['garden.plant', 'answer'],
  ]);
});

test('#kernel.answer leaves the question open when the policy denies the answer', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.rulings.answer = 'deny';

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const open = await ctx.capability.act('kernel.questions', { state: 'open' });

  expect({
    answered: answered.kind,
    open: open.kind === 'done' ? open.value.length : null,
  }).toStrictEqual({
    answered: 'denied',
    open: 1,
  });
});

test('#kernel.answer denies an answer the policy would ask about, and runs nothing', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.rulings.answer = 'ask';

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  expect(answered).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: { text: 'ruled on kernel.answer', credits: [] },
  });
});

test('#kernel.answer keeps the edited words from the rule, as content', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.judged.length = 0;

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
    edits: [{ path: ['name'], value: 'gate' }],
  });

  expect(ctx.judged[0]?.contentArgs).toStrictEqual(['edits']);
});

test('#kernel.answer rejects without asking the policy about the held action', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.judged.length = 0;

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'reject',
    seenDescriptionVersion: held.version,
  });

  expect({
    answered,
    judged: ctx.judged.map((input) => [input.operation, input.impact]),
  }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: { kind: 'rejected', actionID: held.asked.actionID, byActorID: 'owner' },
      },
      sources: [
        { type: 'kernel.question', id: held.question.id },
        { type: 'kernel.action', id: held.asked.actionID },
      ],
    },
    judged: [
      [
        'kernel.answer',
        { changesData: true, undoable: false, destinations: [], contacts: [], widensAccess: false },
      ],
      [
        'kernel.answer',
        { changesData: true, undoable: false, destinations: [], contacts: [], widensAccess: false },
      ],

      // Asked again in the write that keeps the answer.
      [
        'kernel.answer',
        { changesData: true, undoable: false, destinations: [], contacts: [], widensAccess: false },
      ],
    ],
  });
});

test('#kernel.answer returns what the action it ran gave back', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: held.asked.actionID,
      value: { bedID: expect.any(String), name: 'herbs' },
      sources: expect.any(Array),
    },
  });
});

test.each([
  {
    name: 'the action it ran',
    pick: (actionID: string) => ({ type: 'kernel.action', id: actionID }),
  },
  {
    name: 'what the action wrote',
    pick: (_actionID: string, bedID: string) => ({ type: 'garden.bed', id: bedID }),
  },
])('#kernel.answer keeps its original settlement after forgetting $name', async (row) => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  invariant(answered.value.kind === 'answered', `the plant ran, got ${answered.value.kind}`);
  invariant(answered.value.result.kind === 'done', 'the plant is done');

  const planted = z.object({ bedID: z.string() }).parse(answered.value.result.value);

  const before = await ctx.host.readActionPayloads(answered.actionID);

  const forgotten = await ctx.capability.act('kernel.forget', {
    subject: row.pick(held.asked.actionID, planted.bedID),
  });

  const kept = await ctx.host.readActionPayloads(answered.actionID);

  invariant(forgotten.kind === 'done');

  expect(forgotten.value.erasedEvents).toBeGreaterThan(0);
  expect(before.settled).toMatchObject({ kind: 'present', payload: { result: { kind: 'done' } } });
  expect(kept.settled).toStrictEqual(before.settled);
});

test.each([
  { name: 'the answer is judged', check: 'new' },
  { name: 'an answer to paused work is kept', check: 'answer' },
])(
  "#kernel.answer keeps why an action's impact failed as $name, once that action is forgotten",
  async (row) => {
    const ctx = await setupTest();
    const held = await ctx.askToPlant('herbs');

    await ctx.capability.act('kernel.pause', {});

    // The impact fails once the rules have judged the plant with this check.
    ctx.view.onImpact = (name) => {
      const isJudged = ctx.judged.some(
        (input) => input.operation === 'garden.plant' && input.check.kind === row.check,
      );

      invariant(!isJudged, `no room for ${name}`);
    };

    const answered = await ctx.capability.act('kernel.answer', {
      questionID: held.question.id,
      choice: 'approve',
      seenDescriptionVersion: held.version,
    });

    invariant(answered.kind === 'failed', `the impact fails the answer, got ${answered.kind}`);

    const before = await ctx.host.readActionPayloads(answered.actionID);

    const forgotten = await ctx.capability.act('kernel.forget', {
      subject: { type: 'kernel.action', id: held.asked.actionID },
    });

    const kept = await ctx.host.readActionPayloads(answered.actionID);

    invariant(forgotten.kind === 'done');

    expect(forgotten.value.erasedEvents).toBeGreaterThan(0);
    expect(before.settled).toMatchObject({ payload: { result: { reason: answered.reason } } });
    expect(kept.settled).toStrictEqual(before.settled);

    expect({ reason: answered.reason, settled: kept.settled }).toStrictEqual({
      reason: expect.stringMatching(/^the impact of kernel\.answer failed: .*no room for herbs$/u),
      settled: expect.objectContaining({ kind: 'present' }),
    });
  },
);

test('#kernel.answer returns unknown for a question nixie does not hold', async () => {
  const ctx = await setupTest();

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: toTagged<QuestionID>('q-missing'),
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  const result: unknown = answered;

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'unknown', questionID: 'q-missing' },
    sources: [],
  });
});

test('#kernel.answer lets exactly one of two concurrent approvals run the action', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  const answer = {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  };

  const both = await Promise.all([
    ctx.capability.act('kernel.answer', answer),
    ctx.capability.act('kernel.answer', answer),
  ]);

  const kinds = both.map((result) => (result.kind === 'done' ? result.value.kind : result.kind));

  expect(kinds.toSorted()).toStrictEqual(['answered', 'closed']);
});

test('#kernel.answer approves an action once after a restart', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');
  const restarted = await ctx.host.restart([buildTestGarden(ctx.view)]);

  const answered = await restarted.capability().act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: held.asked.actionID,
      value: { bedID: expect.any(String), name: 'herbs' },
      sources: expect.any(Array),
    },
  });
});

test('#kernel.answer answers stale with the current description once it changed after it was shown', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.view.label = 'a raised bed';

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'stale',
    current: {
      sentence: 'Plant a raised bed named herbs.',
      fields: [{ label: 'Name', value: 'herbs', edit: { path: ['name'], kind: 'text' } }],
    },
  });
});

test('#kernel.answer answers stale, without showing the basis, once only the basis changed after it was shown', async () => {
  const ctx = await setupTest();

  ctx.view.basis = 'version 1';

  const held = await ctx.askToPlant('herbs');

  ctx.view.basis = 'version 2';

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'stale',
    current: {
      sentence: 'Plant a bed named herbs.',
      fields: [{ label: 'Name', value: 'herbs', edit: { path: ['name'], kind: 'text' } }],
    },
  });
});

test('#kernel.answer runs nothing and leaves the question open when the policy now denies the held action', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  ctx.rulings.plantAnswer = 'deny';

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'not-run',
    result: {
      kind: 'denied',
      actionID: held.asked.actionID,
      reason: { text: 'ruled on garden.plant', credits: [] },
    },
  });

  const open = await ctx.capability.act('kernel.questions', { state: 'open' });

  const openIDs = open.kind === 'done' ? open.value.map((question) => question.id) : null;

  expect(openIDs).toStrictEqual([held.question.id]);
});

test('#kernel.answer judges the held action with the presence the answer came with', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');

  await ctx.host
    .capability(undefined, { transport: 'web' })
    .act(
      'kernel.answer',
      { questionID: held.question.id, choice: 'approve', seenDescriptionVersion: held.version },
      { presence: { transport: 'web', evidence: { tapped: true } } },
    );

  const checks = ctx.judged
    .filter((input) => input.operation === 'garden.plant' && input.check.kind === 'answer')
    .map((input) => input.presence);

  expect(checks).toStrictEqual([
    { transport: 'web', evidence: { tapped: true } },
    { transport: 'web', evidence: { tapped: true } },
  ]);
});

test('#kernel.answer approves a held send with an edited address, delivering once to the edited address', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPost('ana@example.test');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
    edits: [{ path: ['to'], value: 'bo@example.test' }],
  });

  const kind = answered.kind === 'done' ? answered.value.kind : answered.kind;

  expect(kind).toBe('answered');

  await waitFor(() => {
    expect(ctx.delivered).toStrictEqual([{ to: 'bo@example.test', text: 'hello' }]);
  });
});

test('#kernel.answer shows the answer checks of an approved send the edited destination, and asks nothing twice', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPost('ana@example.test');

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
    edits: [{ path: ['to'], value: 'bo@example.test' }],
  });

  await waitFor(() => {
    expect(ctx.delivered).toHaveLength(1);
  });

  const checks = ctx.judged
    .filter((input) => input.operation !== 'kernel.questions' && input.check.kind !== 'attempt')
    .map((input) => [
      input.operation,
      input.check.kind,
      input.impact.destinations.map((destination) => destination.id),
    ]);

  expect(checks).toStrictEqual([
    ['mail.post', 'new', ['ana@example.test']],
    ['kernel.answer', 'new', ['bo@example.test']],
    ['kernel.answer', 'new', ['bo@example.test']],
    ['mail.post', 'answer', ['bo@example.test']],
    ['mail.post', 'answer', ['bo@example.test']],
  ]);
});

test('#kernel.answer leaves one question, closed, after an approved send', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPost('ana@example.test');

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  await waitFor(() => {
    expect(ctx.delivered).toHaveLength(1);
  });

  const questions: unknown = await ctx.readAllQuestions();

  expect(questions).toStrictEqual([[held.asked.actionID, 'answered']]);
});

test('#kernel.answer returns the refusal of an approved action with its sentence for the user', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPost('cy@blocked.test');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'refused',
      actionID: held.asked.actionID,
      refusal: { blocked: 'cy@blocked.test' },
      sentence: 'cy@blocked.test takes no mail from nixie.',
    },
  });
});

test('#kernel.answer shows the attempt check of an approved send the edited destination', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPost('ana@example.test');

  await ctx.capability.act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
    edits: [{ path: ['to'], value: 'bo@example.test' }],
  });

  await waitFor(() => {
    expect(ctx.delivered).toHaveLength(1);
  });

  const attempts = ctx.judged
    .filter((input) => input.check.kind === 'attempt')
    .map((input) => input.impact.destinations.map((destination) => destination.id));

  expect(attempts).toStrictEqual([['bo@example.test']]);
});

test('#kernel.questions lists a held action whose operation the host no longer installs with the plain words it kept, offering only Reject', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');
  const restarted = await ctx.restartWithoutGarden();
  const listed = await restarted.capability().act('kernel.questions', { state: 'open' });

  expect(listed).toMatchObject({
    kind: 'done',
    value: [
      {
        id: held.question.id,
        operation: 'garden.plant',
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Plant a bed named herbs.',
            fields: [{ label: 'Name', value: 'herbs' }],
          },
          version: expect.stringMatching(/^kept\//u),
        },
        choices: [{ choice: 'reject', label: 'Reject' }],
      },
    ],
  });
});

test('#kernel.answer refuses to approve a held action whose operation the host no longer installs, and names it', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');
  const restarted = await ctx.restartWithoutGarden();

  const answered = await restarted.capability().act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'invalid-edit',
      issues: [
        {
          path: ['choice'],
          message:
            'garden.plant is not installed in this host, so the action can only be rejected or dropped',
        },
      ],
    },
  });
});

test('#kernel.answer refuses to approve a held action whose input is damaged, and keeps its question open', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');
  const restarted = await ctx.damageHeldInput(held.asked.actionID);

  const answered = await restarted.capability().act('kernel.answer', {
    questionID: held.question.id,
    choice: 'approve',
    seenDescriptionVersion: held.version,
  });

  const listed = await restarted.capability().act('kernel.questions', { state: 'open' });

  expect({ answered, listed }).toMatchObject({
    answered: {
      kind: 'done',
      value: {
        kind: 'invalid-edit',
        issues: [
          {
            path: ['choice'],
            message: expect.stringMatching(
              /^the held input could not be opened: .+, so the action can only be rejected or dropped$/u,
            ),
          },
        ],
      },
    },
    listed: { kind: 'done', value: [{ id: held.question.id, state: { kind: 'open' } }] },
  });
});

test('#kernel.answer rejects a held action whose operation the host no longer installs', async () => {
  const ctx = await setupTest();
  const held = await ctx.askToPlant('herbs');
  const restarted = await ctx.restartWithoutGarden();

  const answered = await restarted.capability().act('kernel.answer', {
    questionID: held.question.id,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  expect(answered).toMatchObject({ kind: 'done', value: { kind: 'answered' } });
});

test('#kernel.answer answers a second approval the same live and after a rebuild, once the approved action is forgotten', async () => {
  const ctx = await setupTest();
  const planted = await ctx.askToPlant('bean');

  const approve = {
    questionID: planted.question.id,
    choice: 'approve',
    seenDescriptionVersion: planted.version,
  } as const;

  await ctx.capability.act('kernel.answer', approve);

  await ctx.capability.act('kernel.forget', {
    subject: { type: 'kernel.action', id: planted.asked.actionID },
  });

  const live = {
    second: await ctx.capability.act('kernel.answer', approve),
    questions: await ctx.capability.act('kernel.questions', {}),
  };

  invariant(live.second.kind === 'done' && live.questions.kind === 'done', 'both reads ran live');

  await seedStaleProjections(ctx.host.store);

  const rebuilt = await ctx.host.restart();

  const afterRebuild = {
    second: await rebuilt.capability().act('kernel.answer', approve),
    questions: await rebuilt.capability().act('kernel.questions', {}),
  };

  expect(afterRebuild).toStrictEqual({
    second: { ...live.second, actionID: expect.any(String) },
    questions: { ...live.questions, actionID: expect.any(String) },
  });
});
