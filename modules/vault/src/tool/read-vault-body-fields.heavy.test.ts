import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { startTestVault } from '../test-utils';
import { probeVaultEntryChanged } from './probe-vault-entry-changed';
import { readVaultBodyFields } from './read-vault-body-fields';

async function setupTest() {
  const api = await startTestVault();

  const added = await writeEntryAdd(api.vault.context, {
    label: 'library card',
    origins: ['https://library.example.org'],
    username: 'nix@example.net',
    password: 'Zk3-plain-password-77',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const request = (tool: string, entryVersion: number) => ({
    tool,
    thread: 'conversation',
    input: { tab: 't1', account: added.account, submit: 'E3' },
    callSequence: 1,
    expectURL: 'https://library.example.org/login',
    expectWindow: {
      account: added.account,
      origin: 'https://library.example.org',
      entryVersion,
    },
  });

  return { api, account: added.account, request, log: api.vault.context.log };
}

test('it shows the sign-in card with the account, label, group name, username and origin', async () => {
  const ctx = await setupTest();
  const fields = await readVaultBodyFields(ctx.log, ctx.request('account.sign_in', 1));

  expect(fields).toStrictEqual({
    status: 'fields',
    fields: {
      account: ctx.account,
      label: 'library card',
      group: 'household',
      username: 'nix@example.net',
      origin: 'https://library.example.org',
    },
    sentence: 'Sign in to library card at https://library.example.org.',
    approveLabel: 'Sign in',
    hiddenFields: ['tab', 'submit'],
  });
});

test('it says forgotten on the card once the entry is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true));

  const fields = await readVaultBodyFields(ctx.log, ctx.request('account.sign_in', 1));

  expect(fields).toMatchObject({ fields: { label: 'forgotten', state: 'forgotten' } });
});

test('it shows the origins of the entry beside the new one on the add_origin card', async () => {
  const ctx = await setupTest();

  const fields = await readVaultBodyFields(ctx.log, {
    ...ctx.request('account.add_origin', 1),
    expectWindow: {
      account: ctx.account,
      origin: 'https://login.library.example.org',
      entryVersion: 1,
    },
  });

  expect(fields).toMatchObject({
    fields: {
      origins: 'https://library.example.org',
      'new origin': 'https://login.library.example.org',
    },
  });
});

test('it leaves the card of another tool alone', async () => {
  const ctx = await setupTest();
  const fields = await readVaultBodyFields(ctx.log, ctx.request('mail.send', 1));

  expect(fields).toStrictEqual({ status: 'none' });
});

test('it finds an entry that changed since the proposal', async () => {
  const ctx = await setupTest();

  await ctx.api.vault.updateEntry({
    account: ctx.account,
    group: undefined,
    password: 'Another-password-99',
    guard: () => Promise.resolve(true),
  });

  const changed = await probeVaultEntryChanged(
    ctx.log.writer.db,
    ctx.request('account.sign_in', 1),
  );

  const unchanged = await probeVaultEntryChanged(
    ctx.log.writer.db,
    ctx.request('account.sign_in', 2),
  );

  expect([changed, unchanged]).toStrictEqual([true, false]);
});

test('it shows the sign-up card with the label, username, group name and origin, and no account', async () => {
  const ctx = await setupTest();
  const [group] = await ctx.api.vault.readGroups();

  const fields = await readVaultBodyFields(ctx.log, {
    tool: 'account.sign_up',
    thread: 'conversation',
    input: { tab: 't1', label: 'garden forum', username: 'nix@example.net', submit: 'E9' },
    callSequence: 1,
    expectURL: 'https://forum.example.org/join',
    expectWindow: {
      account: '',
      origin: 'https://forum.example.org',
      entryVersion: 0,
      group: group?.shortID ?? '',
    },
  });

  expect(fields).toStrictEqual({
    status: 'fields',
    fields: {
      label: 'garden forum',
      username: 'nix@example.net',
      group: 'household',
      origin: 'https://forum.example.org',
    },
    sentence: 'Sign up for garden forum at https://forum.example.org.',
    approveLabel: 'Sign up',
    hiddenFields: ['tab', 'submit', 'passwordRules', 'group'],
  });
});

test('it shows the rotate card with the account and origin', async () => {
  const ctx = await setupTest();
  const fields = await readVaultBodyFields(ctx.log, ctx.request('account.rotate', 1));

  expect(fields).toMatchObject({
    status: 'fields',
    sentence: 'Change the password of library card at https://library.example.org.',
    approveLabel: 'Change the password',
  });
});
