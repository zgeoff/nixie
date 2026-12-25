import { expect, test } from 'bun:test';
import { buildCreatedDefinition } from './build-created-definition.ts';

test('it holds a new task to the accounts that were there when it was asked for', () => {
  const definition = buildCreatedDefinition(
    { startsOn: null },
    {
      accounts: [
        { type: 'mail.account', id: 'quay', name: 'Quay', connectedAtMs: 10 },
        { type: 'mail.account', id: 'pier', name: 'Pier', connectedAtMs: 21 },
      ],
      onlyUses: [],
    },
    20,
  );

  expect(definition.accounts).toStrictEqual([{ type: 'mail.account', id: 'quay' }]);
});
