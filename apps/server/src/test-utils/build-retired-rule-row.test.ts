import { expect, test } from 'bun:test';
import { buildRetiredRuleRow } from './build-retired-rule-row';

test.each([
  {
    title: 'tasks',
    form: { id: 'r', outcome: 'ask', contexts: ['task'], tasks: ['d'] },
    old: { id: 'r', outcome: 'ask', contexts: ['task'], definitions: ['d'] },
  },
  {
    title: 'a condition that reads task',
    form: { id: 'r', outcome: 'ask', cel: 'task == "d" && args.task == "x"', note: 'n' },
    old: { id: 'r', outcome: 'ask', cel: 'definition == "d" && args.task == "x"', note: 'n' },
  },
])('it writes $title in the retired names', (row) => {
  expect(buildRetiredRuleRow(row.form)?.form).toStrictEqual(row.old);
});

test('it gives a rule with no current name no old row', () => {
  expect(buildRetiredRuleRow({ id: 'r', outcome: 'ask', contexts: ['task'] })).toBeNull();
});

test('it hashes the canonical JSON of the old form', () => {
  const hasher = new Bun.CryptoHasher('sha256');

  hasher.update('{"definitions":["d"],"id":"r","outcome":"ask"}');

  expect(buildRetiredRuleRow({ id: 'r', outcome: 'ask', tasks: ['d'] })?.hash).toBe(
    hasher.digest('hex'),
  );
});
