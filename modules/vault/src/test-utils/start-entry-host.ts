import type { InputOf } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { buildAddEntry } from '../entry/build-add-entry.ts';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { startLockHost } from './start-lock-host.ts';

type AddInput = InputOf<ReturnType<typeof buildAddEntry>>;

type NewPassword = Extract<AddInput, { readonly kind: 'password' }>;

type HostOptions = Parameters<typeof startLockHost>[0];

// A host whose vault has entries, which the tests add as you do.
export async function startEntryHost(options: HostOptions = {}) {
  const lockHost = await startLockHost(options);

  const you = lockHost.you;

  const add = async (input: AddInput) => {
    const added = await you.act('vault.add', input);

    invariant(added.kind === 'done', () => `the add ended ${JSON.stringify(added)}`);

    return added.value.entryID;
  };

  const readEntries = async () => {
    const read = await you.act('vault.read-entries', {});

    invariant(read.kind === 'done', () => `the read ended ${JSON.stringify(read)}`);

    return read.value;
  };

  return {
    ...lockHost,
    readEntries,

    // An account of yours at https://tide.example, unless the test says otherwise.
    addPassword: (input: Partial<NewPassword> = {}) =>
      add({
        kind: 'password',
        label: 'Tide shop',
        sites: ['https://tide.example'],
        username: 'marlow@post.example',
        password: 'low-tide-at-dawn',
        isAssistantOwned: false,
        ...input,
      }),
    addCard: () =>
      add({
        kind: 'card',
        label: 'Blue card',
        number: '4242424242424242',
        expiry: '04/29',
        code: '737',
      }),
    readEntry: async (entryID: string) => {
      const read = await readEntries();

      return read.entries.find((entry) => entry.entryID === entryID);
    },

    // Sets the locks up with the passkey fern, and locks the entry.
    lockEntry: async (entryID: string) => {
      const client = createTestLockClient();

      lockHost.live.add('fern');

      await lockHost.setUp(client, 'fern', 'code-moss');

      const locked = await you.actByName('vault.lock', { entryID });

      invariant(locked.kind === 'done', () => `the lock ended ${JSON.stringify(locked)}`);

      return client;
    },

    // The one value that an entry holds, as a reveal shows it.
    reveal: async (entryID: string) => {
      const read = await readEntries();

      const [ref] = read.entries.find((entry) => entry.entryID === entryID)?.refs ?? [];

      invariant(ref !== undefined, 'the entry holds a value');

      return you.actByName('secrets.reveal', { ref });
    },
  };
}
