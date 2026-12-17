import { expect, test } from 'bun:test';
import { buildMockPolicyInput } from '../test-utils/build-mock-policy-input.ts';
import { toConditionInput, toRuledAction } from './to-ruled-action.ts';

test('#toRuledAction gives an operation that declares no effects its own name as its effect', () => {
  const action = toRuledAction(buildMockPolicyInput({ effects: [] }), 'UTC');

  expect(action.effects).toStrictEqual(['notebook.write']);
});

test('#toRuledAction reads every argument as content when the operation marks none', () => {
  const action = toRuledAction(buildMockPolicyInput(), 'Europe/London');

  expect(action).toStrictEqual({
    operation: 'notebook.write',
    actorID: 'assistant',
    effects: ['notebook.write'],
    cause: [{ type: 'agent.thread', id: 'main' }],
    impact: { changesData: true, undoable: true, destinations: [], widensAccess: false },
    input: { title: 'groceries' },
    contentArgs: 'all',
    atMs: Date.UTC(2031, 2, 3),
    zone: 'Europe/London',
  });
});

test('#toRuledAction reads the content arguments the operation marks', () => {
  const action = toRuledAction(buildMockPolicyInput({ contentArgs: ['body'] }), 'UTC');

  expect(action.contentArgs).toStrictEqual(new Set(['body']));
});

test('#toConditionInput gives a condition the cause types and the place IDs', () => {
  const input = buildMockPolicyInput({
    cause: [
      { type: 'tasks.run', id: 'r1' },
      { type: 'tasks.job', id: 'j1' },
    ],
    impact: {
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'email', id: 'sam@school.example' }],
      widensAccess: false,
    },
  });

  expect(toConditionInput(toRuledAction(input, 'UTC'))).toStrictEqual({
    operation: 'notebook.write',
    effects: ['notebook.write'],
    cause: ['tasks.run', 'tasks.job'],
    actor: 'assistant',
    args: { title: 'groceries' },
    contentArgs: 'all',
    destinations: ['sam@school.example'],
    atMs: Date.UTC(2031, 2, 3),
    zone: 'UTC',
  });
});
