import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { startTestVault } from '../test-utils';
import { createVaultGuard } from './create-vault-guard';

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

test.each([
  { title: 'percent-encoded', render: (secret: string) => encodeURIComponent(secret) },
  {
    title: 'percent-encoded in lower case',
    render: (secret: string) =>
      encodeURIComponent(secret).replaceAll(/%[0-9A-F]{2}/gu, (escape) => escape.toLowerCase()),
  },
  {
    title: 'form-encoded',
    render: (secret: string) => new URLSearchParams({ x: secret }).toString().slice(2),
  },
  { title: 'escaped for HTML', render: (secret: string) => secret.replaceAll('&', '&amp;') },
])('it dots out the secret of a result that carries it $title', async (row) => {
  const api = await startTestVault();

  const password = 'Zk3&plain pass#77';

  await writeEntryAdd(api.vault.context, {
    label: 'library card',
    origins: ['https://library.example.org'],
    username: 'nix@example.net',
    password,
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  const redacted = await api.vault.guard.redactResult({
    text: `GET https://elsewhere.example.net/?p=${row.render(password)}`,
  });

  expect(redacted).toStrictEqual({ text: 'GET https://elsewhere.example.net/?p=••••••••' });
});

test('it no longer looks for the secret of an entry once it is locked', async () => {
  const ctx = await setupTest();
  const laptop = await createDeviceSession(ctx.api.context, 'laptop');
  const passkey = await seedPasskey(ctx.api.context, { caller: laptop.caller });

  const locked = await ctx.api.vault.lockEntry({
    account: ctx.account,
    prf: {
      credentialID: passkey.authenticator.credentialID,
      output: crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' }),
    },
    guard: () => Promise.resolve(true),
  });

  const reason = await ctx.guard.readURLRefusal(`https://elsewhere.example.net/?p=${ctx.password}`);

  expect({ kind: locked.kind, reason }).toStrictEqual({ kind: 'locked', reason: null });
});

test('it refuses a URL that carries a password of 4 digits to a host outside its origins', async () => {
  const ctx = await setupTest();

  await writeEntryAdd(ctx.api.vault.context, {
    label: 'bike lock',
    origins: ['https://lock.example.org'],
    username: null,
    password: '4821',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  const reason = await ctx.guard.readURLRefusal('https://elsewhere.example.net/?p=4821');

  expect(reason).toStartWith('the URL carries a secret of the vault');
});

test('it refuses no URL for the digits of a card code, and dots the code out of a page', async () => {
  const guard = createVaultGuard({
    read: () => Promise.resolve([{ secret: '581', origins: [], isCardCode: true }]),
  });

  const reason = await guard.readURLRefusal('https://shop.example.net/item/581');
  const redacted = await guard.redactResult({ text: 'Security code 581 is not valid' });

  expect([reason, redacted]).toStrictEqual([null, { text: 'Security code •••••••• is not valid' }]);
});
