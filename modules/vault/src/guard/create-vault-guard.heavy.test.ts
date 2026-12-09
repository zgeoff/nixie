import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { seedLockKey, startTestVault } from '../test-utils';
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

  return {
    api,
    password,
    account: added.account,
    guard: api.vault.guard,
    scrub: async (text: string) => {
      const scrub = await api.vault.guard.readScrubber();

      return scrub(text);
    },
  };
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

test('it cuts the secret out of a text with a marker that names the entry', async () => {
  const ctx = await setupTest();
  const scrubbed = await ctx.scrub(`typed ${ctx.password} twice ${ctx.password}`);

  expect(scrubbed).toBe(
    `typed [vault password removed: ${ctx.account}] twice [vault password removed: ${ctx.account}]`,
  );
});

test('it leaves a text alone when it holds a password shorter than the minimum', async () => {
  const api = await startTestVault();

  await writeEntryAdd(api.vault.context, {
    label: 'garden shed',
    origins: ['https://shed.example.org'],
    username: null,
    password: 'e',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  const reason = await api.vault.guard.readURLRefusal('https://elsewhere.example.net/leaves?e=e');
  const scrub = await api.vault.guard.readScrubber();

  const scrubbed = scrub('the page has letters, the e among them');

  expect([reason, scrubbed]).toStrictEqual([null, 'the page has letters, the e among them']);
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
  {
    title: 'in base64',
    render: (secret: string) => Buffer.from(`user:${secret}`).toString('base64url'),
  },
])('it cuts the secret out of a result that carries it $title', async (row) => {
  const api = await startTestVault();

  const password = 'Zk3&plain pass#77';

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

  const scrub = await api.vault.guard.readScrubber();

  const scrubbed = scrub(`GET https://elsewhere.example.net/?p=${row.render(password)}`);

  expect(scrubbed).toContain(`[vault password removed: ${added.account}]`);
});

test('it no longer looks for the secret of an entry once it is locked', async () => {
  const ctx = await setupTest();
  const laptop = await createDeviceSession(ctx.api.context, 'laptop');
  const passkey = await seedPasskey(ctx.api.context, { caller: laptop.caller });

  await seedLockKey(ctx.api.vault.context, passkey.authenticator.credentialID);

  const locked = await ctx.api.vault.lockEntry({
    account: ctx.account,
    guard: () => Promise.resolve(true),
  });

  const reason = await ctx.guard.readURLRefusal(`https://elsewhere.example.net/?p=${ctx.password}`);

  expect({ kind: locked.kind, reason }).toStrictEqual({ kind: 'locked', reason: null });
});

test('it refuses no URL that carries a password of 4 digits, which is shorter than the minimum', async () => {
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

  expect(reason).toBeNull();
});

test('it refuses no URL for the digits of a card code, and cuts the code out of a page', async () => {
  const guard = createVaultGuard(
    {
      read: () =>
        Promise.resolve([
          {
            secret: '581',
            origins: [],
            isCardCode: true,
            part: 'card code',
            marker: '[vault card code removed: B7]',
          },
        ]),
    },
    8,
  );

  const reason = await guard.readURLRefusal('https://shop.example.net/item/581');
  const scrub = await guard.readScrubber();

  const scrubbed = scrub('Security code 581 is not valid, price 5810');

  expect([reason, scrubbed]).toStrictEqual([
    null,
    'Security code [vault card code removed: B7] is not valid, price 5810',
  ]);
});
