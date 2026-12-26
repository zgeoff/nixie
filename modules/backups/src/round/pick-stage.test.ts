import { expect, test } from 'bun:test';
import { pickStage } from './pick-stage.ts';
import type { StageFacts } from './pick-stage.ts';

test.each<[string, Partial<StageFacts>, ReturnType<typeof pickStage>]>([
  ['stages nothing before the interval is over', {}, null],
  ['stages the first set at once', { newest: null }, 'schedule'],
  [
    'stages a set an interval after the last',
    { newest: { state: 'published', logSeq: 5, stagedAtMs: 9000 } },
    'schedule',
  ],
  [
    'counts a failed set towards the interval',
    { newest: { state: 'failed', logSeq: 5, stagedAtMs: 9500 } },
    null,
  ],
  [
    'stages a set when the clock went back past the last',
    { newest: { state: 'published', logSeq: 5, stagedAtMs: 90_000 } },
    'schedule',
  ],
  ['stages a set at once after a forget', { lastForgetSeq: 6 }, 'forget'],
  ['stages none for a forget that the newest set holds', { lastForgetSeq: 5 }, null],
  ['stages a set that was asked for', { isAsked: true }, 'asked'],
  ['puts a forget before an ask', { isAsked: true, lastForgetSeq: 6 }, 'forget'],
  [
    'stages nothing while a set waits, whatever is due',
    {
      isAsked: true,
      lastForgetSeq: 6,
      newest: { state: 'staged', logSeq: 5, stagedAtMs: 0 },
    },
    null,
  ],
])('it %s', (_name, facts, expected) => {
  const quiet: StageFacts = {
    nowMs: 10_000,
    everyMs: 1000,
    lastForgetSeq: 0,
    newest: { state: 'published', logSeq: 5, stagedAtMs: 9500 },
    isAsked: false,
  };

  expect(pickStage({ ...quiet, ...facts })).toBe(expected);
});
