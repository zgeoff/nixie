import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { createOpenKeys } from '../lock/create-open-keys';
import { seedLockKey, seedSealedEntry, startTestVault } from '../test-utils';
import { revealEntry } from './reveal-entry';
import { writeEntryAdd } from './write-entry-add';

async function setupTest() {
  const api = await startTestVault();

  const added = await writeEntryAdd(api.vault.context, {
    label: 'seed swap forum',
    origins: ['https://seeds.example.org'],
    username: null,
    password: 'Qv8-plain-password-41',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const laptop = await createDeviceSession(api.context, 'laptop');

  const passkey = await seedPasskey(api.context, {
    caller: laptop.caller,
    origin: 'https://nixie.example.org',
  });

  const credentialID = passkey.authenticator.credentialID;

  // the entries that the reveal registered with the credential store, which it passes on
  const registered: string[] = [];

  return {
    account: added.account,
    registered,
    lockSealed: async () => {
      await seedLockKey(api.vault.context, credentialID);
      await seedSealedEntry(api.vault.context, added.account);
    },
    reveal: (entryKey: string) =>
      revealEntry(
        api.vault.context,
        {
          ...api.store,
          registerVault: (ref, spec) => {
            registered.push(ref.entryID);

            return api.store.registerVault(ref, spec);
          },
        },
        createOpenKeys(api.context.clock),
        {
          account: added.account,
          device: laptop.caller.identityID,
          keyAnswer: { credentialID, entryKey },
        },
      ),
  };
}

test('it registers nothing with the credential store for a key that does not open the sealed entry', async () => {
  const ctx = await setupTest();

  await ctx.lockSealed();

  const wrongKey = new Uint8Array(32)
    .fill(47)
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  const result = await ctx.reveal(wrongKey);

  expect({ result, registered: ctx.registered }).toStrictEqual({
    result: { kind: 'key_mismatch' },
    registered: [],
  });
});
