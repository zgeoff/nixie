import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createRules } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { secrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { buildSkimmedPurse } from '../test-utils/build-skimmed-purse.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import type { Actors } from './types.ts';

interface Checkout {
  readonly shop: string;
  readonly frame: string;
}

// The assistant with a purse, under the distribution's own rules and consent.
async function setupTest() {
  const actors: Actors = {
    owner: { id: 'owner', label: 'you' },
    assistant: { id: 'assistant', label: 'the assistant' },
    host: { id: 'host', label: 'the host' },
    'sign-in': { id: 'sign-in', label: 'sign-in' },
    reader: { id: 'reader', label: 'a reader' },
    screen: { id: 'screen', label: 'a wall screen' },
  };

  const ruling = createRules({
    maxMandateHours: 24,
    grants: null,
    consent: buildNixieConsent(actors, { canTap: false, isPresent: () => false }),
    readZone: () => Promise.resolve('UTC'),
  });

  const secretsService = secrets.create({ alsoKnown: new Set() });
  const purse = buildSkimmedPurse(secretsService);

  const testHost = await startTestHost({
    features: [ruling.feature, purse.feature],
    services: [secretsService],
    policy: ruling.policy,
    actors: Object.values(actors),
  });

  const you = testHost.host.capability(actors.owner, ['rules.change', 'purse.add']);
  const assistant = testHost.host.capability(actors.assistant, ['purse.pay']);

  return {
    typed: purse.typed,
    writeRule: async (body: RuleBody) => {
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
