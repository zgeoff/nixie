import { expect, test } from 'bun:test';
import { pickWakes } from './pick-wakes.ts';

test.each([
  [
    'a rule that never woke',
    [{ ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: null }],
    1000,
  ],
  [
    'a rule whose window passed',
    [{ ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: 400 }],
    1000,
  ],
  [
    'a rule inside its window',
    [{ ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: 900 }],
    1500,
  ],
  [
    'a rule with a wake still to come',
    [{ ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: 1200 }],
    1200,
  ],
  [
    'a rule inside its window beside one that is ready',
    [
      { ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: 900 },
      { ruleID: 'rule-2', threadID: 'home', windowMs: 600, lastWakeAtMs: null },
    ],
    1000,
  ],
])('it wakes the thread of %s once, as soon as a rule allows', (_name, rules, atMs) => {
  expect(pickWakes(rules, 1000)).toStrictEqual([
    { threadID: 'home', ruleIDs: rules.map((entry) => entry.ruleID), wake: { atMs } },
  ]);
});

test('it wakes each thread by its own rules', () => {
  const wakes = pickWakes(
    [
      { ruleID: 'rule-1', threadID: 'home', windowMs: 600, lastWakeAtMs: 900 },
      { ruleID: 'rule-2', threadID: 'task-1', windowMs: 600, lastWakeAtMs: null },
    ],
    1000,
  );

  expect(wakes.map((wake) => [wake.threadID, wake.wake.atMs])).toStrictEqual([
    ['home', 1500],
    ['task-1', 1000],
  ]);
});
