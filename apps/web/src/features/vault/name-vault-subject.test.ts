import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameVaultSubject } from './name-vault-subject.ts';

function setupTest() {
  const entry = {
    kind: 'password' as const,
    groupID: 'group-1',
    username: null,
    sites: [],
    isAssistantOwned: false,
    isPending: false,
    isLocked: false,
    refs: [],
    warning: null,
  };

  const stub = buildStubNixie({
    'vault.read-entries': {
      entries: [
        {
          ...entry,
          entryID: 'entry-1',
          shortID: 'acc_k3m9',
          label: 'Tide shop',
          isForgotten: false,
        },
        { ...entry, entryID: 'entry-2', shortID: 'acc_p7w2', label: null, isForgotten: true },
      ],
      groups: [{ groupID: 'group-1', name: 'market', isDefault: true }],
      takesCards: true,
    },
  });

  return {
    name: (type: string, id: string) =>
      nameVaultSubject({ type, id }, (operation, input) => runRead(stub.nixie, operation, input)),
  };
}

test.each([
  ['vault.entry', 'entry-1', 'the vault entry “Tide shop”'],
  ['vault.group', 'group-1', 'the vault group “market”'],
])('it names a %s by the words you gave it', async (type, id, name) => {
  const ctx = setupTest();

  const named = await ctx.name(type, id);

  expect(named).toBe(name);
});

test.each([
  ['a forgotten entry', 'vault.entry', 'entry-2'],
  ['an entry that is not there', 'vault.entry', 'entry-9'],
  ['a group that is gone', 'vault.group', 'group-9'],
])('it has no name for %s', async (_subject, type, id) => {
  const ctx = setupTest();

  const named = await ctx.name(type, id);

  expect(named).toBeNull();
});
