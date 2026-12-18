import { expect, test } from 'bun:test';
import { listOperations } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { rules } from '../rules.ts';
import type { RuleBody } from '../types.ts';
import { PAGE_STANDS_MS, buildWalletFeature } from './build-wallet-feature.ts';
import { createVaultFeature } from './create-vault-feature.ts';

async function setupTest() {
  const submitted: string[] = [];
  const vault = createVaultFeature();

  const wallet = buildWalletFeature({
    listCards: vault.listCards,
    currency: 'USD',
    findRate: (from) => (from === 'JPY' ? 0.01 : null),
    submit: (page) => {
      submitted.push(page);

      return Promise.resolve({ status: 'paid' });
    },
  });

  const ruling = rules();
  const features = [ruling.feature, vault.feature, wallet] as const;

  const testHost = await startTestHost({
    features,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: ruling.policy({
      you: 'owner',
      operations: () => listOperations(features),
      readZone: () => 'UTC',
      isFreshTap: () => false,
      widensAccess: 'ask',
      alwaysAsk: ['vault.open-locked'],
      widenByRule: [],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 3_600_000,
    }),
    workers: 'running',
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'vault.add-card',
    'wallet.save-page',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'wallet.pay',
    'vault.reveal',
  ]);

  return {
    submitted,
    owner,
    assistant,
    clock: testHost.clock,
    addRule: async (body: RuleBody) => {
      const written = await owner.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', 'the rule was not written');
    },
    addCard: async (group: string, locked: boolean) => {
      const added = await owner.act('vault.add-card', { group, locked });

      invariant(added.kind === 'done', 'the card was not added');

      return added.value.card;
    },
    addPage: async (total = '12.00', currency = 'USD') => {
      const saved = await owner.act('wallet.save-page', { host: 'seeds.example', total, currency });

      invariant(saved.kind === 'done', 'the page was not saved');

      return saved.value.page;
    },
    readQuestions: async () => {
      const read = await owner.act('kernel.questions', {});

      invariant(read.kind === 'done', 'the questions were not read');

      return read.value;
    },
  };
}

test('it pays with an unlocked card that a rule allows', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'pay', ruling: 'allow', effects: ['wallet.pay', 'vault.*'] });
  await ctx.addCard('everyday', false);

  const page = await ctx.addPage();
  const result = await ctx.assistant.act('wallet.pay', { page, total: '12.00' });

  expect(result).toMatchObject({ kind: 'done', value: { status: 'paid' } });
});

test('it asks before a locked card is used, though a rule allows every effect', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'pay', ruling: 'allow', effects: ['wallet.pay', 'vault.*'] });
  await ctx.addCard('everyday', true);

  const page = await ctx.addPage();
  const result = await ctx.assistant.act('wallet.pay', { page, total: '12.00' });

  expect(result).toMatchObject({
    kind: 'asked',
    reason: { text: 'it does vault.open-locked, which always asks' },
  });

  expect(ctx.submitted).toStrictEqual([]);
});

test("it asks before the holder's own operation opens a locked card too", async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'pay', ruling: 'allow', effects: ['wallet.pay', 'vault.*'] });

  const card = await ctx.addCard('everyday', true);
  const result = await ctx.assistant.act('vault.reveal', { card });

  expect(result).toMatchObject({ kind: 'asked' });
});

test('it refuses a card in a group that a rule denies', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'pay', ruling: 'allow', effects: ['wallet.pay', 'vault.*'] });

  await ctx.addRule({
    name: 'not the savings',
    ruling: 'deny',
    uses: [{ type: 'vault.group', in: ['savings'] }],
  });

  const savings = await ctx.addCard('savings', false);
  const everyday = await ctx.addCard('everyday', false);
  const page = await ctx.addPage();
  const denied = await ctx.assistant.act('wallet.pay', { page, total: '12.00', card: savings });
  const paid = await ctx.assistant.act('wallet.pay', { page, total: '12.00', card: everyday });

  expect([denied.kind, paid.kind]).toStrictEqual(['denied', 'done']);
});

test('it lets an allow rule cover one group alone', async () => {
  const ctx = await setupTest();

  await ctx.addRule({
    name: 'pay',
    ruling: 'allow',
    effects: ['wallet.pay', 'vault.*'],
    uses: [{ type: 'vault.group', in: ['everyday'] }],
  });

  const savings = await ctx.addCard('savings', false);
  const everyday = await ctx.addCard('everyday', false);
  const page = await ctx.addPage();
  const asked = await ctx.assistant.act('wallet.pay', { page, total: '12.00', card: savings });
  const paid = await ctx.assistant.act('wallet.pay', { page, total: '12.00', card: everyday });

  expect([asked.kind, paid.kind]).toStrictEqual(['asked', 'done']);
});

test('it refuses with fields and no question when the call can not work', async () => {
  const ctx = await setupTest();

  await ctx.addCard('everyday', true);

  const page = await ctx.addPage();
  const result = await ctx.assistant.act('wallet.pay', { page, total: '9.00' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'total-differs', pageTotal: '12.00' },
    sentence: 'The page asks 12.00.',
  });

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([]);
});

test('it asks for a new read, and no approval, when the saved page is old', async () => {
  const ctx = await setupTest();

  await ctx.addCard('everyday', true);

  const page = await ctx.addPage();

  ctx.clock.advance(PAGE_STANDS_MS + 1);

  const result = await ctx.assistant.act('wallet.pay', { page, total: '12.00' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'read-the-page-again' } });
});

test('it pays on an approval that came long after the page was read', async () => {
  const ctx = await setupTest();

  await ctx.addCard('everyday', true);

  const page = await ctx.addPage();
  const asked = await ctx.assistant.act('wallet.pay', { page, total: '12.00' });

  invariant(asked.kind === 'asked', 'the payment did not ask');

  const [question] = await ctx.readQuestions();

  invariant(question?.description.kind === 'drawn', 'the question was not drawn');

  ctx.clock.advance(PAGE_STANDS_MS * 10);

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect(answered.kind).toBe('done');

  await waitFor(() => {
    expect(ctx.submitted).toStrictEqual([page]);
  });
});

test('it offers a rule for what this payment did and used, and not for a locked card', async () => {
  const ctx = await setupTest();

  await ctx.addCard('everyday', false);

  const page = await ctx.addPage();
  const asked = await ctx.assistant.act('wallet.pay', { page, total: '12.00' });

  invariant(asked.kind === 'asked', 'the payment did not ask');

  expect(asked.reason?.detail).toMatchObject({
    always: { effects: ['wallet.pay'], uses: expect.any(Array) },
  });
});

test.each([
  ['a price in dollars under the limit', '12.00', 'USD', 'done'],
  ['a price in dollars over it', '31.00', 'USD', 'asked'],
  ['a large number that is a small price', '1200', 'JPY', 'done'],
  ['a price that comes to more than the limit', '4000', 'JPY', 'asked'],
] as const)('it holds %s to a limit of 30 dollars', async (_name, total, currency, kind) => {
  const ctx = await setupTest();

  await ctx.addRule({
    name: 'small payments',
    ruling: 'allow',
    effects: ['wallet.pay', 'vault.*'],
    impact: { price: { atMost: 30 } },
  });

  await ctx.addCard('everyday', false);

  const page = await ctx.addPage(total, currency);
  const result = await ctx.assistant.act('wallet.pay', { page, total });

  expect(result.kind).toBe(kind);
});

test('it asks when nobody has the rate, though a rule allows any payment', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'pay', ruling: 'allow', effects: ['wallet.pay', 'vault.*'] });
  await ctx.addCard('everyday', false);

  const page = await ctx.addPage('5.00', 'XTS');
  const result = await ctx.assistant.act('wallet.pay', { page, total: '5.00' });

  expect(result).toMatchObject({
    kind: 'asked',
    reason: { text: 'nixie has no exchange rate today, so it does not know what it costs' },
  });
});
