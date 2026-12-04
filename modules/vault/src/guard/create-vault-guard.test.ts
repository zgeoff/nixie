import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { startTestVault } from '../test-utils';

async function setupTest() {
  const api = await startTestVault();

  const password = 'Zk3-plain-password-77';

  const added = await writeEntryAdd(api.vault.context, {
    label: 'library card',
    origins: ['https://library.example.org'],
    username: 'nix@example.net',
    password,
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  return { api, password, account: added.account, guard: api.vault.guard };
}

test('it refuses a URL that carries the secret to a host outside the entry’s origins', async () => {
  const ctx = await setupTest();
  const reason = await ctx.guard.readURLRefusal(`https://elsewhere.example.net/?p=${ctx.password}`);

  expect(reason).toStartWith('the URL carries a secret of the vault');
});

test('it refuses a URL that carries the secret in its encoded form', async () => {
  const ctx = await setupTest();

  const encoded = encodeURIComponent(`pw ${ctx.password}`);

  const reason = await ctx.guard.readURLRefusal(`https://elsewhere.example.net/?p=${encoded}`);

  expect(reason).toStartWith('the URL carries a secret of the vault');
});

test('it passes a URL that carries the secret to an origin of the entry', async () => {
  const ctx = await setupTest();
  const reason = await ctx.guard.readURLRefusal(`https://library.example.org/?p=${ctx.password}`);

  expect(reason).toBeNull();
});

test('it passes a URL that carries no secret', async () => {
  const ctx = await setupTest();
  const reason = await ctx.guard.readURLRefusal('https://elsewhere.example.net/?q=plum');

  expect(reason).toBeNull();
});

test('it stops looking for the secret of a forgotten entry', async () => {
  const ctx = await setupTest();

  await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true));

  const reason = await ctx.guard.readURLRefusal(`https://elsewhere.example.net/?p=${ctx.password}`);

  expect(reason).toBeNull();
});

test('it dots out the secret in every string of a nested result', async () => {
  const ctx = await setupTest();

  const redacted = await ctx.guard.redactResult({
    text: `typed ${ctx.password}`,
    nested: { list: [ctx.password, 'plain'], count: 2 },
  });

  expect(redacted).toStrictEqual({
    text: 'typed ••••••••',
    nested: { list: ['••••••••', 'plain'], count: 2 },
  });
});

test('it dots out a secret of 3 characters', async () => {
  const ctx = await setupTest();

  const added = await writeEntryAdd(ctx.api.vault.context, {
    label: 'garden shed',
    origins: ['https://shed.example.org'],
    username: null,
    password: 'q7z',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  const redacted = await ctx.guard.redactResult({ text: 'typed q7z' });

  expect([added.kind, redacted]).toStrictEqual(['added', { text: 'typed ••••••••' }]);
});
