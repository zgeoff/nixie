import { expect, test } from 'bun:test';
import { pickNixieDecision } from './build-nixie-policy.ts';

test.each(['memory.forget', 'notebook.write', 'loop.interrupt'])(
  'it lets the owner call %s with no rules in force',
  (operation) => {
    expect(
      pickNixieDecision([], {
        actor: { actorID: 'owner-1', role: 'owner' },
        operation,
        input: {},
        nowMs: Date.UTC(2031, 2, 4),
        context: {},
      }),
    ).toStrictEqual({ kind: 'allow' });
  },
);

test.each(['conversation.read', 'conversation.post', 'memory.context'])(
  'it lets the host make the call %s for the loop with no rules in force',
  (operation) => {
    expect(
      pickNixieDecision([], {
        actor: { actorID: 'assistant-1', role: 'assistant' },
        operation,
        input: {},
        nowMs: Date.UTC(2031, 2, 4),
        context: {},
      }),
    ).toStrictEqual({ kind: 'allow' });
  },
);

test('it holds a tool call of the assistant when no rule is in force', () => {
  expect(
    pickNixieDecision([], {
      actor: { actorID: 'assistant-1', role: 'assistant' },
      operation: 'memory.remember',
      input: { text: 'The owner keeps bees.' },
      nowMs: Date.UTC(2031, 2, 4),
      context: {},
    }),
  ).toStrictEqual({ kind: 'hold', reason: 'no rule allows memory.remember' });
});

test('it denies the assistant an operation outside its grant, whatever the rules allow', () => {
  expect(
    pickNixieDecision([{ id: 'allow-all', outcome: 'allow', hasCondition: false }], {
      actor: { actorID: 'assistant-1', role: 'assistant' },
      operation: 'memory.forget',
      input: {},
      nowMs: Date.UTC(2031, 2, 4),
      context: {},
    }),
  ).toStrictEqual({ kind: 'deny', reason: 'no grant of the role assistant names memory.forget' });
});

test("it reads the operation's effects and the call's job into the rules", () => {
  const rules = [
    { id: 'allow-memory', outcome: 'allow', effects: ['memory_write'], hasCondition: false },
    { id: 'ask-weekly', outcome: 'ask', tasks: ['weekly-review'], hasCondition: false },
  ] as const;

  const call = {
    actor: { actorID: 'assistant-1', role: 'assistant' },
    operation: 'memory.pin',
    input: {},
    nowMs: Date.UTC(2031, 2, 4),
  } as const;

  expect([
    pickNixieDecision(rules, { ...call, context: {} }),
    pickNixieDecision(rules, { ...call, context: { taskID: 'task-1', jobID: 'weekly-review' } }),
  ]).toStrictEqual([
    { kind: 'allow' },
    { kind: 'hold', reason: 'the rule ask-weekly asks before memory.pin' },
  ]);
});
