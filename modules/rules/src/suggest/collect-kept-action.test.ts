import { expect, test } from 'bun:test';
import { buildMockPolicyInput } from '../test-utils/build-mock-policy-input.ts';
import { collectKeptAction } from './collect-kept-action.ts';

test.each([
  ['a known price', 12],
  ['a price of nothing', 0],
  ['an unknown price', null],
])('it keeps %s as it is', (_title, price) => {
  const asked = buildMockPolicyInput({
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
      price,
    },
  });

  expect(collectKeptAction(asked, [], {})).toStrictEqual({
    operation: 'notebook.write',
    effects: ['notebook.write'],
    actor: { id: 'assistant', label: 'the assistant' },
    causeTypes: ['agent.thread'],
    change: { changesData: true, undoable: false, widensAccess: false },
    destinations: [],
    contacts: [],
    uses: [],
    price,
    args: {},
  });
});
