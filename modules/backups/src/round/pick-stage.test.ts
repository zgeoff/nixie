import { expect, test } from 'bun:test';
import { pickStage } from './pick-stage.ts';
import type { StageFacts } from './pick-stage.ts';

test.each<[string, Partial<StageFacts>, ReturnType<typeof pickStage>]>([
  ['stages nothing before the interval is over', {}, null],
  ['stages the first set at once', { newest: null }, 'schedule'],
  [
    'stages a set an interval after the last',
    { newest: { state: 'published', stagedAtMs: 9000 } },
    'schedule',
  ],
  [
    'counts a failed set towards the interval',
    { newest: { state: 'failed', stagedAtMs: 9500 } },
    null,
  ],
  [
    'stages a set when the clock went back past the last',
    { newest: { state: 'published', stagedAtMs: 90_000 } },
    'schedule',
  ],
  ['stages a set that was asked for', { isAsked: true }, 'asked'],
  [
    'stages nothing while a set waits, whatever is due',
    {
      isAsked: true,
      newest: { state: 'staged', stagedAtMs: 0 },
    },
    null,
  ],
])('it %s', (_name, facts, expected) => {
  const quiet: StageFacts = {
    nowMs: 10_000,
    everyMs: 1000,
    newest: { state: 'published', stagedAtMs: 9500 },
    isAsked: false,
  };

  expect(pickStage({ ...quiet, ...facts })).toBe(expected);
});
