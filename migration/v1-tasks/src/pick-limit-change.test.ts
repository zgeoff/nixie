import { expect, test } from 'bun:test';
import { pickLimitChange } from './pick-limit-change';

test.each([
  ['no taskRun section', undefined],
  ['an empty taskRun section', {}],
  ['empty default and max maps', { default: {}, max: {} }],
])('it changes nothing for %s, since v1 then set no limit', (_case, taskRun) => {
  expect(pickLimitChange(taskRun)).toStrictEqual({ kind: 'none' });
});

test('it names every meter in the change, with no limit on each one v1 left out', () => {
  expect(
    pickLimitChange({ default: { turns: 40 }, max: { turns: 100, dollars: 5 } }),
  ).toStrictEqual({
    kind: 'change',
    input: { default: { turns: 40, dollars: null }, max: { turns: 100, dollars: 5 } },
    meters: [
      { path: 'default.turns', value: 40 },
      { path: 'max.turns', value: 100 },
      { path: 'max.dollars', value: 5 },
    ],
  });
});

test.each([
  ['a taskRun that is not a map', 'lots', "models.limits.taskRun isn't a map v1 could read"],
  [
    'a default that is not a map',
    { default: 4 },
    "models.limits.taskRun.default isn't a map v1 could read",
  ],
  [
    'turns that are not whole',
    { default: { turns: 2.5 } },
    "models.limits.taskRun.default.turns isn't a whole number above 0",
  ],
  [
    'dollars at 0',
    { max: { dollars: 0 } },
    "models.limits.taskRun.max.dollars isn't a number above 0",
  ],
  [
    'dollars as text',
    { max: { dollars: '5' } },
    "models.limits.taskRun.max.dollars isn't a number above 0",
  ],
])('it reports %s as unreadable', (_case, taskRun, detail) => {
  expect(pickLimitChange(taskRun)).toStrictEqual({ kind: 'unreadable', detail });
});
