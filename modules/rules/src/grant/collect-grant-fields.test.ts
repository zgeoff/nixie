import { expect, test } from 'bun:test';
import { collectGrantFields } from './collect-grant-fields.ts';
import type { Grant } from './types.ts';

function setupTest() {
  const grant: Omit<Grant, 'operations' | 'places' | 'settings'> = {
    name: 'the task "Water the beds"',
    runType: 'tasks.run',
    actorID: 'assistant',
    runsAgain: true,
    had: null,
  };

  return { grant };
}

test('it lists the shop without suggesting that a frame limits the grant', () => {
  const ctx = setupTest();

  const fields = collectGrantFields({
    ...ctx.grant,
    operations: ['wallet.pay'],
    places: ['host shop.test', 'payment-frame https://pay.test'],
    settings: [],
  });

  expect(fields).toStrictEqual([
    { label: 'Tools', value: 'wallet.pay' },
    { label: 'Places', value: 'host shop.test' },
  ]);
});

test('it lists the tools, the places and each setting of a first card', () => {
  const ctx = setupTest();

  const fields = collectGrantFields({
    ...ctx.grant,
    operations: ['garden.water', 'garden.dig'],
    places: ['host seeds.test', 'address'],
    settings: [
      { label: 'Cap for each task run', before: null, after: ['$2.50'] },
      { label: 'Skills', before: null, after: ['pruning', 'soil care'] },
    ],
  });

  expect(fields).toStrictEqual([
    { label: 'Tools', value: 'garden.water, garden.dig' },
    { label: 'Places', value: 'host "seeds.test", any address' },
    { label: 'Cap for each task run', value: '$2.50' },
    { label: 'Skills', value: '"pruning", "soil care"' },
  ]);
});

test('it names only the tools and places that a change adds, and each setting before and after', () => {
  const ctx = setupTest();

  const fields = collectGrantFields({
    ...ctx.grant,
    operations: ['garden.water', 'garden.dig'],
    places: ['host seeds.test', 'address sam@shop.example'],
    had: { operations: ['garden.water'], places: ['address sam@shop.example'] },
    settings: [
      { label: 'Turns', before: ['40'], after: ['60'] },
      { label: 'Accounts', before: [], after: ['shed'] },
      { label: 'Skills', before: null, after: ['pruning'] },
    ],
  });

  expect(fields).toStrictEqual([
    { label: 'Added tools', value: 'garden.dig' },
    { label: 'Added places', value: 'host seeds.test' },
    { label: 'Turns', value: 'from 40 to 60' },
    { label: 'Accounts', value: 'from none to "shed"' },
    { label: 'Skills', value: '"pruning"' },
  ]);
});

test('it quotes a setting whose words would read as more of the card', () => {
  const ctx = setupTest();

  const fields = collectGrantFields({
    ...ctx.grant,
    operations: [],
    places: [],
    settings: [
      { label: 'Skills', before: [], after: ['pruning, soil to none'] },
      { label: 'Accounts', before: ['shed'], after: ['None'] },
    ],
  });

  expect(fields).toStrictEqual([
    { label: 'Skills', value: 'from none to "pruning, soil to none"' },
    { label: 'Accounts', value: 'from "shed" to "None"' },
  ]);
});
