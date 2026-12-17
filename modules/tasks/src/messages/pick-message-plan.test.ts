import { expect, test } from 'bun:test';
import { pickMessagePlan } from './pick-message-plan.ts';

test('it sends a message one hop past its sender, and wakes a running task', () => {
  expect(
    pickMessagePlan(
      { from: 'conversation', to: 'planner', wake: true },
      { senderHop: 2, receiver: 'running', isLimitTold: false, hopLimit: 20 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 3,
    state: 'sent',
    wakes: true,
    hold: null,
    tellsOwner: false,
  });
});

test('it sends a message that reaches the limit exactly, and wakes the receiver', () => {
  expect(
    pickMessagePlan(
      { from: 'planner', to: 'critic', wake: true },
      { senderHop: 2, receiver: 'running', isLimitTold: false, hopLimit: 3 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 3,
    state: 'sent',
    wakes: true,
    hold: null,
    tellsOwner: false,
  });
});

test('it gives a task a message one hop past the limit with no wake, and tells the owner', () => {
  expect(
    pickMessagePlan(
      { from: 'planner', to: 'critic', wake: true },
      { senderHop: 3, receiver: 'running', isLimitTold: false, hopLimit: 3 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 4,
    state: 'sent',
    wakes: false,
    hold: 'hop-limit',
    tellsOwner: true,
  });
});

test('it holds a message to the main thread past the limit, and tells the owner only once', () => {
  expect(
    pickMessagePlan(
      { from: 'planner', to: 'conversation', wake: true },
      { senderHop: 3, receiver: 'conversation', isLimitTold: true, hopLimit: 3 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 4,
    state: 'held',
    wakes: false,
    hold: 'hop-limit',
    tellsOwner: false,
  });
});

test('it sends a message with no wake as no hold, past the limit too, and wakes nobody', () => {
  expect(
    pickMessagePlan(
      { from: 'planner', to: 'critic', wake: false },
      { senderHop: 5, receiver: 'running', isLimitTold: false, hopLimit: 3 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 6,
    state: 'sent',
    wakes: false,
    hold: null,
    tellsOwner: false,
  });
});

test("it keeps a message to a task resting between a job's runs for its next run", () => {
  expect(
    pickMessagePlan(
      { from: 'conversation', to: 'gardener', wake: true },
      { senderHop: 0, receiver: 'idle', isLimitTold: false, hopLimit: 20 },
    ),
  ).toStrictEqual({
    kind: 'send',
    hop: 1,
    state: 'next-run',
    wakes: false,
    hold: 'next-run',
    tellsOwner: false,
  });
});

test.each([
  ['self', { from: 'planner', to: 'planner' }, 'running'],
  ['not-found', { from: 'planner', to: 'nobody' }, null],
  ['ended', { from: 'planner', to: 'critic' }, 'done'],
  ['ended', { from: 'planner', to: 'critic' }, 'stopped'],
] as const)('it refuses as %s a message to %o when the receiver is %p', (reason, ids, receiver) => {
  expect(
    pickMessagePlan(
      { ...ids, wake: true },
      { senderHop: 0, receiver, isLimitTold: false, hopLimit: 20 },
    ),
  ).toStrictEqual({ kind: 'refused', reason });
});
