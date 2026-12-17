import { expect, test } from 'bun:test';
import { pickRuling } from './match/pick-ruling.ts';
import { toConditionInput } from './policy/to-ruled-action.ts';
import { STARTER_RULES } from './starter-rules.ts';
import { buildMockRuledAction } from './test-utils/build-mock-ruled-action.ts';
import { buildMockStoredRule } from './test-utils/build-mock-stored-rule.ts';
import type { RuledAction } from './types.ts';

function setupTest() {
  const stored = STARTER_RULES.map((body) => buildMockStoredRule(body));

  return {
    pick: (action: RuledAction) =>
      pickRuling(stored, action, () => ({
        condition: toConditionInput(action),
      })).kind,
  };
}

test.each([
  [
    'allows a read',
    {
      operation: 'notebook.read',
      actorID: 'assistant',
      changesData: false,
      undoable: true,
      kind: 'allow',
    },
  ],
  [
    'allows a change inside nixie that can be undone',
    {
      operation: 'notebook.write',
      actorID: 'assistant',
      changesData: true,
      undoable: true,
      kind: 'allow',
    },
  ],
  [
    "asks about an action that can't be undone",
    {
      operation: 'notebook.forget',
      actorID: 'assistant',
      changesData: true,
      undoable: false,
      kind: 'ask',
    },
  ],
  [
    'allows sign-in to enrol a device, which redeems a code',
    {
      operation: 'devices.enrol',
      actorID: 'system/sign-in',
      changesData: true,
      undoable: false,
      kind: 'allow',
    },
  ],
  [
    'allows sign-in to check a device',
    {
      operation: 'devices.check',
      actorID: 'system/sign-in',
      changesData: false,
      undoable: true,
      kind: 'allow',
    },
  ],
  [
    'asks when another actor enrols a device',
    {
      operation: 'devices.enrol',
      actorID: 'assistant',
      changesData: true,
      undoable: false,
      kind: 'ask',
    },
  ],
  [
    'allows the host to issue an operator code',
    {
      operation: 'devices.issue-operator-code',
      actorID: 'system/host',
      changesData: true,
      undoable: false,
      kind: 'allow',
    },
  ],
  [
    'asks when sign-in issues a code',
    {
      operation: 'devices.issue-operator-code',
      actorID: 'system/sign-in',
      changesData: true,
      undoable: false,
      kind: 'ask',
    },
  ],
  [
    'asks when the assistant issues a code',
    {
      operation: 'devices.issue-operator-code',
      actorID: 'assistant',
      changesData: true,
      undoable: false,
      kind: 'ask',
    },
  ],
  [
    "asks when the host does anything else that can't be undone",
    {
      operation: 'devices.revoke-all',
      actorID: 'system/host',
      changesData: true,
      undoable: false,
      kind: 'ask',
    },
  ],
] as const)('it %s', (_title, row) => {
  const ctx = setupTest();

  const action = buildMockRuledAction({
    operation: row.operation,
    effects: [row.operation],
    actorID: row.actorID,
    impact: {
      changesData: row.changesData,
      undoable: row.undoable,
      widensAccess: false,
      destinations: [],
    },
  });

  expect(ctx.pick(action)).toBe(row.kind);
});
