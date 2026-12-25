import { expect, test } from 'bun:test';
import { pickAnswer } from './pick-answer.ts';

test.each([
  ['in time', 44_999, 'answer'],
  ['once its time is up', 45_000, 'ring-over'],
] as const)('it answers a ring %s with %s', (_name, nowMs, answer) => {
  const picked = pickAnswer(
    { state: 'ringing', session_id: null, tab_id: null, ring_ends_at_ms: 45_000 },
    { sessionID: 'desk', tabID: 'tab-one', nowMs },
  );

  expect(picked).toBe(answer);
});

test.each([
  ['the same tab again', 'connecting', 'desk', 'tab-one', 'repeat'],
  ['the same tab of a live call', 'live', 'desk', 'tab-one', 'repeat'],
  ['a reloaded page of the same browser', 'connecting', 'desk', 'tab-two', 'move'],
  ['a second tab once it is live', 'live', 'desk', 'tab-two', 'ring-over'],
  ['another browser', 'connecting', 'phone', 'tab-one', 'ring-over'],
  ['a call that ended', 'ended', 'desk', 'tab-one', 'ring-over'],
] as const)('it picks what an answer by %s does', (...given) => {
  const [, state, sessionID, tabID, answer] = given;

  const picked = pickAnswer(
    { state, session_id: 'desk', tab_id: 'tab-one', ring_ends_at_ms: 45_000 },
    { sessionID, tabID, nowMs: 10_000 },
  );

  expect(picked).toBe(answer);
});
