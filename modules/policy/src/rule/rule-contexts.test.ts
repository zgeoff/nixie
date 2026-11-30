import { expect, test } from 'bun:test';
import { ruleContextSchema, ruleContexts } from './rule-contexts';

function setupTest() {
  // the coding test preload lists a context before each test, so a server that lists none starts
  // with none
  ruleContexts.set([]);
}

test('#list holds the core contexts and the ones that a feature lists', () => {
  setupTest();

  ruleContexts.set([{ name: 'garden', label: 'a garden visit' }]);

  expect(ruleContexts.list()).toStrictEqual(['conversation', 'task', 'garden']);
});

test('#getLabel names a listed context in words, and an unlisted one by its name', () => {
  setupTest();

  ruleContexts.set([{ name: 'garden', label: 'a garden visit' }]);

  expect(['task', 'garden', 'orchard'].map((name) => ruleContexts.getLabel(name))).toStrictEqual([
    'a task',
    'a garden visit',
    'orchard',
  ]);
});

test('it refuses a context that no list holds, and reads one that a feature lists', () => {
  setupTest();

  ruleContexts.set([{ name: 'garden', label: 'a garden visit' }]);

  expect(
    ['task', 'garden', 'orchard'].map((name) => ruleContextSchema.safeParse(name).success),
  ).toStrictEqual([true, true, false]);
});
