import { expect, test } from 'bun:test';
import { buildMockPolicyInput } from '../test-utils/build-mock-policy-input.ts';
import { toConditionInput, toRuledAction } from './to-ruled-action.ts';

test('#toRuledAction gives an operation that declares no effects its own name as its effect', () => {
  const action = toRuledAction(buildMockPolicyInput({ effects: [] }), 'UTC', {
    places: [],
    contacts: [],
    uses: [],
  });

  expect(action.effects).toStrictEqual(['notebook.write']);
});

test('#toRuledAction reads every argument as content when the operation marks none', () => {
  const action = toRuledAction(buildMockPolicyInput(), 'Europe/London', {
    places: [],
    contacts: [],
    uses: [],
  });

  expect(action).toStrictEqual({
    operation: 'notebook.write',
    actorID: 'assistant',
    effects: ['notebook.write'],
    cause: [{ type: 'agent.thread', id: 'main' }],
    impact: {
      changesData: true,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
    input: { title: 'groceries' },
    contentArgs: 'all',
    atMs: Date.UTC(2031, 2, 3),
    zone: 'Europe/London',
  });
});

test('#toRuledAction reads the content arguments the operation marks', () => {
  const action = toRuledAction(buildMockPolicyInput({ contentArgs: ['body'] }), 'UTC', {
    places: [],
    contacts: [],
    uses: [],
  });

  expect(action.contentArgs).toStrictEqual(new Set(['body']));
});

test('#toRuledAction reads the places and the things used that the policy read, and the price', () => {
  const input = buildMockPolicyInput({
    impact: {
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'host', id: 'seeds.example' }],
      contacts: [{ origin: 'https://seeds.example', within: null }],
      widensAccess: false,
      uses: [{ type: 'vault.card', id: '9a1f0c2e-5b7d-4e8a-a3c6-0d2f4b6e8a1c' }],
      price: 12,
    },
  });

  const action = toRuledAction(input, 'UTC', {
    places: [{ kind: 'host', id: 'seeds.example', lists: [{ name: '@known', sinceSeq: 0 }] }],
    contacts: [{ kind: 'host', id: 'seeds.example', lists: [] }],
    uses: [{ type: 'vault.card', id: 'crd4' }],
  });

  expect(action).toStrictEqual({
    operation: 'notebook.write',
    actorID: 'assistant',
    effects: ['notebook.write'],
    cause: [{ type: 'agent.thread', id: 'main' }],
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [
        { kind: 'host', id: 'seeds.example', lists: [{ name: '@known', sinceSeq: 0 }] },
      ],
      contacts: [{ kind: 'host', id: 'seeds.example', lists: [] }],
      uses: [{ type: 'vault.card', id: 'crd4' }],
      price: 12,
    },
    input: { title: 'groceries' },
    contentArgs: 'all',
    atMs: Date.UTC(2031, 2, 3),
    zone: 'UTC',
  });
});

test('#toConditionInput gives a condition the cause types and the place IDs', () => {
  const input = buildMockPolicyInput({
    cause: [
      { type: 'tasks.run', id: 'r1' },
      { type: 'tasks.task', id: 'j1' },
    ],
    impact: {
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'email', id: 'sam@school.example' }],
      contacts: [{ origin: 'https://post.example', within: null }],
      widensAccess: false,
    },
  });

  const read = { places: input.impact.destinations, contacts: [], uses: [] };

  expect(toConditionInput(toRuledAction(input, 'UTC', read))).toStrictEqual({
    operation: 'notebook.write',
    effects: ['notebook.write'],
    cause: ['tasks.run', 'tasks.task'],
    actor: 'assistant',
    args: { title: 'groceries' },
    contentArgs: 'all',
    destinations: ['sam@school.example'],
    atMs: Date.UTC(2031, 2, 3),
    zone: 'UTC',
  });
});
