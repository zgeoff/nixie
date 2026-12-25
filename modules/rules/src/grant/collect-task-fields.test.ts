import { expect, test } from 'bun:test';
import { collectTaskFields } from './collect-task-fields.ts';
import type { RuledTask } from './types.ts';

function setupTest() {
  const task: Omit<RuledTask, 'operations' | 'places'> = {
    name: 'Water the beds',
    task: { type: 'tasks.task', id: 'water' },
    runType: 'tasks.run',
    actorID: 'assistant',
    startsLater: true,
  };

  return { task };
}

test('it lists the tools, the places and each setting of a first card', () => {
  const ctx = setupTest();

  const fields = collectTaskFields({
    ...ctx.task,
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

test('it shows each part that a change moves before and after', () => {
  const ctx = setupTest();

  const fields = collectTaskFields({
    ...ctx.task,
    operations: ['garden.water', 'garden.dig'],
    places: ['host seeds.test'],
    agreed: { operations: ['garden.water'], places: [] },
    settings: [
      { label: 'Turns', before: ['40'], after: ['60'] },
      { label: 'Accounts', before: [], after: ['shed'] },
      { label: 'Skills', before: null, after: ['pruning'] },
    ],
  });

  expect(fields).toStrictEqual([
    { label: 'Tools', value: 'from garden.water to garden.water, garden.dig' },
    { label: 'Places', value: 'from none to host seeds.test' },
    { label: 'Turns', value: 'from 40 to 60' },
    { label: 'Accounts', value: 'from none to "shed"' },
    { label: 'Skills', value: '"pruning"' },
  ]);
});

test('it quotes a setting whose words would read as more of the card', () => {
  const ctx = setupTest();

  const fields = collectTaskFields({
    ...ctx.task,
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
