import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Service, ServiceContext } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost } from '@heynixie/kernel/test-utils';
import { createRules } from '@heynixie/rules';
import type { RuleInput } from '@heynixie/rules';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildSkimmedPurse } from '../test-utils/build-skimmed-purse.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixie } from './build-nixie.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';

interface Checkout {
  readonly shop: string;
  readonly frame: string;
}

// The assistant with a purse, under the distribution's own rules and consent.
async function setupTest() {
  const actors = buildMockActors();
  const worker = { id: 'assistant', label: 'the assistant' };

  const ruling = createRules({
    consent: buildNixieConsent(actors, { canTap: false, isPresent: () => false }),
    readZone: () => Promise.resolve('UTC'),
  });

  const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });
  const purse = buildSkimmedPurse(secretsService);

  const testHost = await startTestHost({
    features: [ruling.feature, purse.feature],
    services: [secretsService],
    policy: ruling.policy,
    actors: [...Object.values(actors), worker],
  });

  const you = testHost.host.capability(actors.owner, ['rules.change', 'purse.add']);
  const assistant = testHost.host.capability(worker, ['purse.pay']);

  return {
    typed: purse.typed,
    writeRule: async (body: RuleInput) => {
      const written = await you.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', () => `the rule ended ${JSON.stringify(written)}`);
    },
    addCard: async () => {
      const added = await you.act('purse.add', {});

      invariant(added.kind === 'done', () => `the add ended ${JSON.stringify(added)}`);

      return added.value.card;
    },
    pay: async (card: string, places: Checkout) => {
      const paid = await assistant.act(
        'purse.pay',
        { card, ...places },
        { waitForOutcomeMs: 2000 },
      );

      return paid.kind;
    },
  };
}

test.each([
  ['as its origin', 'https://skim.example'],
  ['with a slash after it', 'https://skim.example/'],
  ['in capitals', 'https://SKIM.example'],
  ['behind the name of another site', 'https://pay.example@skim.example'],
])('it types no card into a payment frame that a rule denies, named %s', async (_name, frame) => {
  const ctx = await setupTest();
  const card = await ctx.addCard();

  await ctx.writeRule({ name: 'payments', ruling: 'allow', effects: ['purse.pay'] });

  await ctx.writeRule({
    name: 'no card at the skimmer',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'payment-frame', in: ['https://skim.example'] }] },
  });

  await ctx.pay(card, { shop: 'shop.example', frame });

  expect(ctx.typed).toStrictEqual([]);
});

test.each([
  ['in capitals', 'https://SKIM.example'],
  ['with the usual port', 'https://skim.example:443'],
])(
  'it types no card into a payment frame that a rule denies, written %s in the rule',
  async (_name, denied) => {
    const ctx = await setupTest();
    const card = await ctx.addCard();

    await ctx.writeRule({ name: 'payments', ruling: 'allow', effects: ['purse.pay'] });

    await ctx.writeRule({
      name: 'no card at the skimmer',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'payment-frame', in: [denied] }] },
    });

    await ctx.pay(card, { shop: 'shop.example', frame: 'https://skim.example' });

    expect(ctx.typed).toStrictEqual([]);
  },
);

test.each([
  ['with the usual port', 'shop.example:443'],
  ['with a slash after it', 'shop.example/'],
  ['with an escaped letter', '%73hop.example'],
])('it types no card at a shop that a rule denies, named %s', async (_name, shop) => {
  const ctx = await setupTest();
  const card = await ctx.addCard();

  await ctx.writeRule({ name: 'payments', ruling: 'allow', effects: ['purse.pay'] });

  await ctx.writeRule({
    name: 'nothing at the shop',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
  });

  await ctx.pay(card, { shop, frame: 'https://skim.example' });

  expect(ctx.typed).toStrictEqual([]);
});

test('it types a card into a payment frame that no rule stops', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();

  await ctx.writeRule({ name: 'payments', ruling: 'allow', effects: ['purse.pay'] });
  await ctx.pay(card, { shop: 'shop.example', frame: 'https://skim.example' });

  expect(ctx.typed).toStrictEqual(['4000001234567899']);
});

test('it reaches the speech service that you approved through the former call connection', async () => {
  const actors = buildMockActors();
  const worker = { id: 'assistant', label: 'the assistant' };
  const origin = 'https://speech.example';

  const plan = buildNixie(actors, {
    homeZone: 'UTC',
    clock: systemClock,
    ids: systemIDs,
    log: () => {},
  }).plan;

  const kit = defineFeature<object>()({ name: 'calls', subjects: {}, migrations: [] });

  const connect = kit.operation({
    description: 'Connects the speech service.',
    input: z.strictObject({}),
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [origin],
    }),
    describe: () => ({ sentence: 'Connect the speech service', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const held: { context: ServiceContext | null } = { context: null };

  const createLine = (): Service => ({
    key: 'line',
    start: (_uses, context) => {
      held.context = context;

      return { works: ['calls.listen'] };
    },
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'calls.connect': connect } })],
    services: [createLine()],
    actors: [...Object.values(actors), worker],
    network: createTestPassNetwork().network,
    formerOperations: plan.formerOperations ?? new Map(),
    authority: {
      questionAccess: (id) => (id === actors.owner.id ? 'answer' : 'hidden'),
      coversContact: (id) => id === actors.owner.id,
    },
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.actor.id === actors.owner.id ? 'allow' : 'ask',
        reason: { text: 'the test asks first', credits: [] },
      }),
  });

  const asked = await testHost.host.capability(worker, ['calls.connect']).act('calls.connect', {});

  const you = testHost.host.capability(actors.owner, ['kernel.questions', 'kernel.answer']);

  const open = await you.act('kernel.questions', { state: 'open' });

  invariant(asked.kind === 'asked' && open.kind === 'done', 'the connection waits for you');

  const [question] = open.value;

  invariant(question?.description.kind === 'drawn', 'the card is drawn');

  await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  // The feature no longer has the operation.
  await testHost.restart([kit.feature({ operations: {} })], [createLine()]);

  const opened = await held.context?.openNetwork({
    feature: 'calls',
    work: 'calls.listen',
    reaches: [{ origin, coveredBy: asked.actionID }],
    signal: new AbortController().signal,
  });

  expect(opened?.refused).toStrictEqual([]);
});
