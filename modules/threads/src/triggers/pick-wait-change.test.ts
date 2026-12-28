import { expect, test } from 'bun:test';
import { z } from 'zod';
import { pickWaitChange } from './pick-wait-change.ts';
import type { AskedChange } from './pick-wait-change.ts';

function setupTest() {
  const asked: AskedChange = {
    standing: {
      wait_id: 'wait-1',
      trigger_name: 'post.arrived',
      thread_id: 'chores/a',
      since_ms: 1000,
      until_ms: 5000,
      broken: null,
    },
    standingMatch: { box: 'red', sender: 'wren' },
    draft: {
      owner: 'thread',
      threadID: 'chores/a',
      when: { on: 'post.arrived', match: { sender: 'wren', box: 'red' } },
      untilMs: undefined,
    },
    nowMs: 2000,
  };

  return { asked };
}

test('it makes a new wait when none stands', () => {
  const ctx = setupTest();
  const change = pickWaitChange({ ...ctx.asked, standing: null, standingMatch: undefined });

  expect(change).toStrictEqual({
    waitID: null,
    endsStanding: false,
    sinceMs: 2000,
    untilMs: null,
    tellsSource: true,
  });
});

test.each([
  ['a thread, without its end', 'thread', null],
  ['an asker, with its end', 'asker', 5000],
] as const)('it goes on with the start of the same wait of %s', (_case, owner, untilMs) => {
  const ctx = setupTest();
  const change = pickWaitChange({ ...ctx.asked, draft: { ...ctx.asked.draft, owner } });

  expect(change).toStrictEqual({
    waitID: 'wait-1',
    endsStanding: false,
    sinceMs: 1000,
    untilMs,
    tellsSource: false,
  });
});

test('it hears from now on, under the same ID, when the match is another', () => {
  const ctx = setupTest();
  const change = pickWaitChange({ ...ctx.asked, standingMatch: { box: 'blue' } });

  expect(change).toStrictEqual({
    waitID: 'wait-1',
    endsStanding: false,
    sinceMs: 2000,
    untilMs: null,
    tellsSource: true,
  });
});

test.each([
  ['trigger', { trigger_name: 'post.rang' }],
  ['thread', { thread_id: 'chores/b' }],
])('it ends the standing wait for another %s', (_case, facts) => {
  const ctx = setupTest();
  const standing = ctx.asked.standing === null ? null : { ...ctx.asked.standing, ...facts };
  const change = pickWaitChange({ ...ctx.asked, standing });

  expect(change).toStrictEqual({
    waitID: null,
    endsStanding: true,
    sinceMs: 2000,
    untilMs: null,
    tellsSource: true,
  });
});

test.each([
  ['keeps the pending time', null, false],
  ['restores the pending time of a broken wait', 'match', true],
] as const)('it %s when both spellings parse alike', (_case, broken, tellsSource) => {
  const ctx = setupTest();
  const standing = ctx.asked.standing === null ? null : { ...ctx.asked.standing, broken };

  const asked = {
    ...ctx.asked,
    standing,
    standingMatch: { sender: 'wren' },
    timing: z.object({ box: z.string().default('red'), sender: z.string() }),
  };

  expect(pickWaitChange(asked)).toStrictEqual({
    waitID: 'wait-1',
    endsStanding: false,
    sinceMs: 2000,
    untilMs: null,
    tellsSource,
  });
});

test('it tells the source of the same wait again when the wait was broken', () => {
  const ctx = setupTest();

  const standing =
    ctx.asked.standing === null ? null : { ...ctx.asked.standing, broken: 'match' as const };

  const change = pickWaitChange({ ...ctx.asked, standing });

  expect(change.tellsSource).toBe(true);
});
