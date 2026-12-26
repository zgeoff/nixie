import { expect, test } from 'bun:test';
import { SendRefusedError, defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createRules } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixiePlaces } from '../places/build-nixie-places.ts';
import { buildNixieBaseRules } from '../rules/build-nixie-starter-rules.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { TAP_LEVELS } from './constants.ts';
import type { Actors, RuleSettings } from './types.ts';

// Adds the taps that the test's own operations take to the ones nixie's take.
async function setupTest(addedTaps: Readonly<Record<string, 'recent' | 'every-time'>> = {}) {
  const actors: Actors = {
    owner: { id: 'owner', label: 'you' },
    assistant: { id: 'assistant', label: 'the assistant' },
    host: { id: 'host', label: 'the host' },
    'sign-in': { id: 'sign-in', label: 'sign-in' },
    reader: { id: 'reader', label: 'a reader' },
    screen: { id: 'screen', label: 'a wall screen' },
  };

  // The evidence of a tap that the test's own transport took.
  const presence = { transport: 'test', evidence: 'tapped' };

  const places = buildNixiePlaces(actors, {
    own: [],
    scrubText: (text) => text,
    readIsActing: () => Promise.resolve(false),
  });

  const consent = buildNixieConsent(actors, {
    canTap: true,
    isPresent: (given) => given.evidence === 'tapped',
  });

  const ruling = createRules({
    maxMandateHours: 24,
    placeLists: places.lists,
    grants: null,
    consent: { ...consent, tapLevels: { ...TAP_LEVELS, ...addedTaps } },
    readZone: () => Promise.resolve('UTC'),
  });

  const attempts: string[] = [];
  let isRefusing = true;
  const note = z.object({ text: z.string(), to: z.string().exactOptional() });
  const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

  const post = kit.feature({
    operations: {
      'post.deliver': kit.operation({
        description: 'Posts a note to a service outside nixie.',
        input: note,
        output: z.null(),
        impact: (input) => ({
          changesData: true,
          undoable: false,
          destinations: [
            input.to === undefined
              ? { kind: 'service', id: 'test-service' }
              : { kind: 'address', id: input.to },
          ],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
        apply: (tx, input) => tx.send({ text: input.text }),
        send: {
          intent: note,
          retry: { kind: 'repeatable' },
          attempt: (intent) => {
            attempts.push(intent.text);

            return isRefusing
              ? Promise.reject(
                  new SendRefusedError('busy', {
                    changed: 'nothing',
                    canClear: true,
                    retryAfterMs: 60_000,
                  }),
                )
              : Promise.resolve(null);
          },
          record: () => Promise.resolve(),
        },
      }),
    },
  });

  const features = [ruling.feature, places.feature, post] as const;

  const testHost = await startTestHost({
    features,
    policy: ruling.policy,
    actors: Object.values(actors),
    startMs: 1_800_000_000_000,
  });

  const you = testHost.host.capability(
    actors.owner,
    [
      'rules.change',
      'kernel.questions',
      'kernel.answer',
      'kernel.forget',
      'places.mark',
      'places.block',
      'places.lift-block',
    ],
    { transport: 'test' },
  );

  const assistant = testHost.host.capability(actors.assistant, [
    'post.deliver',
    'rules.change',
    'places.propose',
    'places.propose-contact',
  ]);

  const block = async (place: string) => {
    const blocked = await you.act('places.block', { place });

    invariant(blocked.kind === 'done', `the block ended ${blocked.kind}`);

    return blocked.value.placeID;
  };

  return {
    attempts,
    presence,
    you,
    assistant,
    block,
    mail: (to: string) => assistant.act('post.deliver', { text: 'Hello.', to }),
    denyBlocked: () => {
      const rule = buildNixieBaseRules(actors).find((body) => body.name === 'deny-blocked');

      invariant(rule !== undefined, 'the base rules deny a blocked place');

      return you.act('rules.change', { kind: 'write', body: rule }, { presence });
    },
    questionLimitsMs: buildNixieConsent(actors, { canTap: true, isPresent: () => true })
      .questionLimitByOperationMs,
    readLimitsDays: (lapseDays: RuleSettings['lapseDays']) => {
      const dayMs = 24 * 60 * 60 * 1000;
      const built = buildNixieConsent(actors, { canTap: true, isPresent: () => true }, lapseDays);

      return {
        action: built.questionLimitMs / dayMs,
        byOperation: Object.fromEntries(
          Object.entries(built.questionLimitByOperationMs ?? {}).map(([name, limitMs]) => [
            name,
            limitMs / dayMs,
          ]),
        ),
      };
    },

    // The base rule that lets the host's commands read and answer cards.
    allowHostApprovals: async () => {
      const written = await you.act(
        'rules.change',
        {
          kind: 'write',
          body: {
            name: 'host approvals',
            ruling: 'allow',
            actors: [actors.host.id],
            effects: ['kernel.questions', 'kernel.answer'],
          },
        },
        { presence },
      );

      invariant(written.kind === 'done', `the rule write ended ${written.kind}`);
    },
    approveAsHost: async () => {
      const host = testHost.host.capability(actors.host, ['kernel.questions', 'kernel.answer']);

      const questions = await host.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      return host.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    stopRefusing: () => {
      isRefusing = false;
    },
    advance: (durationMs: number) => {
      testHost.clock.advance(durationMs);
    },
    runDue: () => testHost.runWorker('kernel.due'),
    post: (text: string) => assistant.act('post.deliver', { text }),
    writeRule: (body: RuleBody) => you.act('rules.change', { kind: 'write', body }, { presence }),
    writeRuleWithoutTap: (body: RuleBody) => you.act('rules.change', { kind: 'write', body }),
    proposeRule: (body: RuleBody) => assistant.act('rules.change', { kind: 'write', body }),
    readOpenQuestions: async () => {
      const questions = await you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      return questions.value;
    },
    approveOpenQuestion: async (hasTap = true) => {
      const acting = hasTap ? { presence } : {};

      const questions = await you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      return you.act(
        'kernel.answer',
        {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        },
        acting,
      );
    },
  };
}

test.each([
  { outcome: 'refuses', effect: 'post.deliver', attempts: ['Hello.'] },
  { outcome: 'still sends', effect: 'rules.change', attempts: ['Hello.', 'Hello.'] },
])('it $outcome an approved send at its next attempt after you deny $effect', async (row) => {
  const ctx = await setupTest();
  const asked = await ctx.post('Hello.');

  invariant(asked.kind === 'asked', `the post ended ${asked.kind}`);

  const approved = await ctx.approveOpenQuestion();

  invariant(approved.kind === 'done', `the approval ended ${approved.kind}`);

  await ctx.runDue();

  ctx.advance(1000);

  const rule = await ctx.writeRule({ name: 'no posts', ruling: 'deny', effects: [row.effect] });

  invariant(rule.kind === 'done', `the rule write ended ${rule.kind}`);

  ctx.stopRefusing();
  ctx.advance(61_000);

  await ctx.runDue();
  await ctx.runDue();

  expect(ctx.attempts).toStrictEqual([...row.attempts]);
});

test('it gives a question about an action 72 hours to wait for an answer', async () => {
  const ctx = await setupTest();

  await ctx.post('Hello.');

  const [question] = await ctx.readOpenQuestions();

  expect(question?.expiry).toStrictEqual({
    atMs: 1_800_000_000_000 + 72 * 60 * 60 * 1000,
    source: 'policy',
  });
});

test('it gives a question about restoring a skill as long as one about retiring it, 14 days', async () => {
  const ctx = await setupTest();

  expect(ctx.questionLimitsMs).toMatchObject({
    'skills.retire': 14 * 24 * 60 * 60 * 1000,
    'skills.restore': 14 * 24 * 60 * 60 * 1000,
  });
});

test('it gives a suggested rule 14 days to wait for an answer', async () => {
  const ctx = await setupTest();

  expect(ctx.questionLimitsMs?.['rules.suggest']).toBe(14 * 24 * 60 * 60 * 1000);
});

test('it gives a question about a rule change 14 days to wait for an answer', async () => {
  const ctx = await setupTest();

  await ctx.proposeRule({ name: 'posts', ruling: 'allow', effects: ['post.deliver'] });

  const [question] = await ctx.readOpenQuestions();

  expect(question?.expiry).toStrictEqual({
    atMs: 1_800_000_000_000 + 14 * 24 * 60 * 60 * 1000,
    source: 'policy',
  });
});

test('it takes a tap for a rule of yours that lets the assistant do more', async () => {
  const ctx = await setupTest();

  const body: RuleBody = { name: 'posts', ruling: 'allow', effects: ['post.deliver'] };

  const refused = await ctx.writeRuleWithoutTap(body);
  const written = await ctx.writeRule(body);

  expect({ refused, written: written.kind }).toMatchObject({
    refused: { kind: 'denied', canRetry: true, reason: { detail: { level: 'recent' } } },
    written: 'done',
  });
});

test('it takes how long each kind of question waits from the settings', async () => {
  const ctx = await setupTest();

  const limits = ctx.readLimitsDays({ action: 4, skill: 10, ruleChange: 11, prompt: 12 });

  expect(limits).toMatchObject({
    action: 4,
    byOperation: { 'skills.write': 10, 'rules.change': 11, 'instructions.edit': 12 },
  });
});

test('it runs a rule change that the host approves, whose card takes a recent tap', async () => {
  const ctx = await setupTest();

  await ctx.allowHostApprovals();
  await ctx.proposeRule({ name: 'posts', ruling: 'allow', effects: ['post.deliver'] });

  const answered = await ctx.approveAsHost();
  const left = await ctx.readOpenQuestions();

  expect({ answered, left }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    left: [],
  });
});

test('it leaves a card that takes a fresh tap open for your browser when the host approves it', async () => {
  const ctx = await setupTest({ 'post.deliver': 'every-time' });

  await ctx.allowHostApprovals();
  await ctx.post('Hello.');

  const answered = await ctx.approveAsHost();
  const left = await ctx.readOpenQuestions();

  expect({ answered, left, attempts: ctx.attempts }).toMatchObject({
    answered: {
      kind: 'done',
      value: {
        kind: 'not-run',
        result: { kind: 'denied', reason: { detail: { level: 'every-time' } } },
      },
    },
    left: [{ operation: 'post.deliver' }],
    attempts: [],
  });
});

test('it takes no tap for a rule of yours that lets the assistant do less', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeRuleWithoutTap({
    name: 'no posts',
    ruling: 'deny',
    effects: ['post.deliver'],
  });

  expect(written.kind).toBe('done');
});

test('it ends a mail that waits to go again once you block its address', async () => {
  const ctx = await setupTest();

  await ctx.denyBlocked();
  await ctx.mail('robin@shop.example');
  await ctx.approveOpenQuestion();
  await ctx.runDue();

  ctx.advance(1000);

  await ctx.block('Robin@Shop.example.');

  ctx.stopRefusing();
  ctx.advance(61_000);

  await ctx.runDue();
  await ctx.runDue();

  // The first attempt alone, which the service refused before the block.
  expect(ctx.attempts).toStrictEqual(['Hello.']);
});

test('it takes no tap to mark a place known or to block one', async () => {
  const ctx = await setupTest();
  const marked = await ctx.you.act('places.mark', { place: 'shop.example' });
  const blocked = await ctx.you.act('places.block', { place: 'ads.example' });

  expect([marked.kind, blocked.kind]).toStrictEqual(['done', 'done']);
});

test('it takes a tap to lift a block, and to forget a blocked place', async () => {
  const ctx = await setupTest();
  const placeID = await ctx.block('shop.example');

  const subject = { type: 'places.place', id: placeID };

  const results = [
    await ctx.you.act('places.lift-block', { placeID, becomes: 'removed' }),
    await ctx.you.act('kernel.forget', { subject }),
    await ctx.you.act('kernel.forget', { subject }, { presence: ctx.presence }),
  ];

  const untapped = { kind: 'denied', canRetry: true, reason: { detail: { level: 'recent' } } };

  expect(results).toMatchObject([untapped, untapped, { kind: 'done' }]);
});

test('it takes a tap to approve a proposal to know a place', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('places.propose', {
    places: [{ place: 'news.example', level: 'known', why: 'You read it.' }],
  });

  const untapped = await ctx.approveOpenQuestion(false);
  const tapped = await ctx.approveOpenQuestion();

  expect([untapped, tapped]).toMatchObject([
    { kind: 'denied', canRetry: true, reason: { detail: { level: 'recent' } } },
    { kind: 'done', value: { kind: 'answered' } },
  ]);
});

test('it takes a tap to approve a proposal that only blocks', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('places.propose', {
    places: [{ place: 'ads.example', level: 'blocked', why: 'It follows you around.' }],
  });

  const untapped = await ctx.approveOpenQuestion(false);

  expect(untapped).toMatchObject({ kind: 'denied', canRetry: true });
});

test('it takes a tap to approve a proposed contact', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('places.propose-contact', { place: 'sam@shop.example', name: 'Sam' });

  const untapped = await ctx.approveOpenQuestion(false);
  const tapped = await ctx.approveOpenQuestion();

  expect([untapped, tapped]).toMatchObject([
    { kind: 'denied', canRetry: true },
    { kind: 'done', value: { kind: 'answered' } },
  ]);
});
