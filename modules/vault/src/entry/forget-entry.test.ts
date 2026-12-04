import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestVault } from '../test-utils';

async function setupTest() {
  const api = await startTestVault();

  const added = await api.vault.addEntry({
    label: 'forum login of the garden club',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'plain-password-12',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return { api, account: added.account };
}

test('it starts no forget when the guard refuses in the start transaction', async () => {
  const ctx = await setupTest();
  const result = await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(false));
  const listed = await ctx.api.vault.readEntries();

  expect({ result, states: listed.map((entry) => entry.state) }).toStrictEqual({
    result: { kind: 'refused' },
    states: ['ready'],
  });
});
