import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createOpenKeys } from '../lock/create-open-keys';
import { startTestVault } from '../test-utils';
import { fillEntry } from './fill-entry';
import { writeEntryAdd } from './write-entry-add';
import { writeEntryUpdate } from './write-entry-update';

async function setupTest() {
  const api = await startTestVault();

  const added = await writeEntryAdd(api.vault.context, {
    label: 'forum login of the garden club',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'first-password-12',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const readVersion = async (): Promise<number> => {
    const facts = await api.vault.readEntryFacts(added.account);

    invariant(facts, 'the entry has facts');

    return facts.version;
  };

  return {
    api,
    account: added.account,
    readVersion,
    update: (password: string) =>
      writeEntryUpdate(api.vault.context, {
        account: added.account,
        group: undefined,
        password,
        guard: () => Promise.resolve(true),
      }),
    fill: (expectedVersion: number, handed: string[]) =>
      fillEntry(
        api.vault.context,
        { store: api.store, openKeys: createOpenKeys(api.context.clock) },
        { account: added.account, expectedVersion },
        (secret) => {
          handed.push(secret);

          return 'sent';
        },
      ),
  };
}

test('it hands the secret off when the entry is at the expected version', async () => {
  const ctx = await setupTest();
  const version = await ctx.readVersion();

  const handed: string[] = [];

  const outcome = await ctx.fill(version, handed);

  expect([outcome, handed]).toStrictEqual([
    { kind: 'filled', result: 'sent' },
    ['first-password-12'],
  ]);
});

test('it hands no secret off when an update moved the entry past the expected version', async () => {
  const ctx = await setupTest();
  const approvedVersion = await ctx.readVersion();

  const handed: string[] = [];

  await ctx.update('second-password-34');

  const outcome = await ctx.fill(approvedVersion, handed);

  expect([outcome, handed]).toStrictEqual([{ kind: 'changed' }, []]);
});

test('it reads an account that does not exist as not found', async () => {
  const ctx = await setupTest();

  const outcome = await fillEntry(
    ctx.api.vault.context,
    { store: ctx.api.store, openKeys: createOpenKeys(ctx.api.context.clock) },
    { account: 'zzzzzzzzzz', expectedVersion: 1 },
    () => 'sent',
  );

  expect(outcome).toStrictEqual({ kind: 'not_found' });
});
