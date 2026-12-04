import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestVault } from '../test-utils';
import { readGroupShortIDs } from './read-group-short-ids';

async function setupTest() {
  const api = await startTestVault();

  return {
    api,
    addGroup: async (name: string) => {
      const added = await api.vault.addGroup({ name, guard: () => Promise.resolve(true) });

      invariant(added.kind === 'added', 'the group is added');

      return added.shortID;
    },
  };
}

test('it reads the short ID of each named group and leaves out a name no group holds', async () => {
  const ctx = await setupTest();
  const clubShortID = await ctx.addGroup('club');
  const groups = await ctx.api.vault.readGroups();

  const household = groups.find((group) => group.name === 'household');

  invariant(household !== undefined, 'the deployment starts with its default group');

  const read = await readGroupShortIDs(ctx.api.writer.db, ['household', 'club', 'garden']);

  expect(read).toStrictEqual(
    new Map([
      ['household', household.shortID],
      ['club', clubShortID],
    ]),
  );
});
