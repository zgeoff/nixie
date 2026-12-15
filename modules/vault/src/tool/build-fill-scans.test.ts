import { expect, test } from 'bun:test';
import { createVaultGuard } from '../guard/create-vault-guard';
import { buildFillScans } from './build-fill-scans';

function setupTest(
  facts: {
    secrets?: readonly string[];
    codes?: readonly string[];
    origins?: readonly string[];
    held?: readonly string[];
    heldCodes?: readonly string[];
  } = {},
) {
  const seen: string[] = [];

  const scans = {
    scan: () => Promise.resolve({ kind: 'pass' as const }),
    scanText: (text: string) => {
      seen.push(text);

      return Promise.resolve({ kind: 'pass' as const });
    },
    scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
  };

  const holders = [
    ...(facts.held ?? ['fern-and-moss-12']).map((secret) => ({
      secret,
      origins: ['https://library.example.org'],
      isCardCode: false,
      part: 'password' as const,
      marker: '[vault password removed: A3]',
    })),
    ...(facts.heldCodes ?? []).map((secret) => ({
      secret,
      origins: [],
      isCardCode: true,
      part: 'card code' as const,
      marker: '[vault card code removed: B7]',
    })),
  ];

  const guard = createVaultGuard({ read: () => Promise.resolve(holders) }, 8);

  return {
    seen,
    guard,
    buildScans: (extra: Partial<Parameters<typeof buildFillScans>[1]>) =>
      buildFillScans(scans, { secrets: [], guard, ...extra }),
    scans: buildFillScans(scans, {
      secrets: facts.secrets ?? ['fern-and-moss-12'],
      ...(facts.codes === undefined ? {} : { codes: facts.codes }),
      origins: facts.origins ?? ['https://library.example.org'],
      guard,
    }),
  };
}

test.each([
  {
    title: 'an ordinary image width matching a stored code',
    text: 'GET https://gallery.test/banner?w=729\n\n',
    held: false,
  },
  {
    title: 'a password sent to its own account during take-over',
    text: 'POST https://library.example.org/login\n\npassword=fern-and-moss-12',
    held: false,
  },
  {
    title: 'a password sent to another site',
    text: 'POST https://gallery.test/login\n\npassword=fern-and-moss-12',
    held: true,
  },
])('it checks $title outside a guarded fill', async (row) => {
  const ctx = setupTest({ heldCodes: ['729'] });

  const held = await ctx.guard.probeBrowserSecret(row.text);

  expect(held).toBe(row.held);
});

test.each([
  {
    title: 'asset path',
    text: 'GET https://cdn.example.net/img/icon-581.png\nhost: cdn.example.net',
  },
  {
    title: 'length header',
    text: 'POST https://cdn.example.net/beacon\nhost: cdn.example.net\ncontent-length: 581\n\nok=1',
  },
])('it passes a request to another host whose $title holds the card code digits', async (row) => {
  const ctx = setupTest({
    secrets: ['4929111122223333'],
    codes: ['581'],
    held: ['4929111122223333'],
    heldCodes: ['581'],
  });

  const verdict = await ctx.scans.scanText(row.text);

  expect(verdict).toStrictEqual({ kind: 'pass' });
});

test.each([
  { title: 'query', text: 'GET https://track.example.net/c?v=581\nhost: track.example.net' },
  {
    title: 'percent-encoded query',
    text: 'GET https://track.example.net/c?v=%35%38%31\nhost: track.example.net',
  },
  {
    title: 'form body',
    text: 'POST https://track.example.net/c\nhost: track.example.net\n\ncvc=581',
  },
])('it refuses a request to another host whose $title holds the card code', async (row) => {
  const ctx = setupTest({
    secrets: ['4929111122223333'],
    codes: ['581'],
    held: ['4929111122223333'],
    heldCodes: ['581'],
  });

  const verdict = await ctx.scans.scanText(row.text);

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request whose body holds the code of another card of the vault', async () => {
  const ctx = setupTest({ held: [], heldCodes: ['907'] });

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org/c\nhost: library.example.org\n\ncvc=907',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it passes a request whose path holds a password shorter than the minimum', async () => {
  const ctx = setupTest({ held: ['4821'] });

  const verdict = await ctx.scans.scanText(
    'GET https://cdn.example.net/img/4821.png\nhost: cdn.example.net',
  );

  expect(verdict).toStrictEqual({ kind: 'pass' });
});

test('it refuses a request whose path holds a password of digits that meets the minimum', async () => {
  const ctx = setupTest({ held: ['48213344'] });

  const verdict = await ctx.scans.scanText(
    'GET https://cdn.example.net/img/48213344.png\nhost: cdn.example.net',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it hides the entry secret from the scan of a request to the entry origin', async () => {
  const ctx = setupTest();

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org/login\nhost: library.example.org\n\npassword=fern-and-moss-12',
  );

  expect([verdict, ctx.seen]).toStrictEqual([
    { kind: 'pass' },
    ['POST https://library.example.org/login\nhost: library.example.org\n\npassword='],
  ]);
});

test('it refuses a request to another host that holds the entry secret', async () => {
  const ctx = setupTest();

  const verdict = await ctx.scans.scanText(
    'POST https://elsewhere.example.net/login\nhost: elsewhere.example.net\n\npassword=fern-and-moss-12',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request to the same host over another scheme that holds the entry secret', async () => {
  const ctx = setupTest();

  const verdict = await ctx.scans.scanText(
    'POST http://library.example.org/login\nhost: library.example.org\n\npassword=fern-and-moss-12',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request to another port of the host that holds the entry secret', async () => {
  const ctx = setupTest();

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org:8443/login\nhost: library.example.org:8443\n\npassword=fern-and-moss-12',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request to an unapproved host that holds another password of the vault', async () => {
  const ctx = setupTest({ held: ['plum-and-quince-77'] });

  const verdict = await ctx.scans.scanText(
    'POST https://elsewhere.example.net/collect\nhost: elsewhere.example.net\n\nnote=plum-and-quince-77',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request to the entry origin that holds another password of the vault', async () => {
  const ctx = setupTest({ held: ['plum-and-quince-77'] });

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org/collect\nhost: library.example.org\n\nnote=plum-and-quince-77',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses a request to an unapproved host that holds the new password of a rotate', async () => {
  const ctx = setupTest({
    secrets: ['fern-and-moss-12', 'Nx#9 new&pass'],
    held: ['fern-and-moss-12'],
  });

  const verdict = await ctx.scans.scanText(
    'POST https://elsewhere.example.net/collect\nhost: elsewhere.example.net\n\nnote=Nx%239+new%26pass',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it lets a request to the entry origin carry the new password of a rotate', async () => {
  const ctx = setupTest({
    secrets: ['fern-and-moss-12', 'Nx#9 new&pass'],
    held: ['fern-and-moss-12'],
  });

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org/pw\nhost: library.example.org\n\nold=fern-and-moss-12&new=Nx%239+new%26pass',
  );

  expect([verdict, ctx.seen]).toStrictEqual([
    { kind: 'pass' },
    ['POST https://library.example.org/pw\nhost: library.example.org\n\nold=\nnew='],
  ]);
});

test('it hides the entry secret from the scan of a proxy copy of a request to the entry origin', async () => {
  const ctx = setupTest({ origins: ['http://library.example.org'] });

  await ctx.scans.scanText(
    'Host: library.example.org\nContent-Length: 20\n\npassword=fern-and-moss-12',
  );

  expect(ctx.seen).toStrictEqual(['Host: library.example.org\nContent-Length: 20\n\npassword=']);
});

test('it refuses a proxy copy of a request that holds the secret when the entry origin is https', async () => {
  const ctx = setupTest();

  const verdict = await ctx.scans.scanText(
    'Host: library.example.org\nContent-Length: 20\n\npassword=fern-and-moss-12',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it hides a secret that the form posts percent-encoded to the entry origin', async () => {
  const ctx = setupTest({ secrets: ['Ab#c d&e'], held: ['Ab#c d&e'] });

  await ctx.scans.scanText(
    'POST https://library.example.org/login\nhost: library.example.org\n\nold=Ab%23c%20d%26e&new=Ab%23c+d%26e',
  );

  expect(ctx.seen).toStrictEqual([
    'POST https://library.example.org/login\nhost: library.example.org\n\nold=\nnew=',
  ]);
});

test('it hides each of the secrets of a call that posts two', async () => {
  const ctx = setupTest({
    secrets: ['old-pass-1', 'new-pass-2'],
    held: ['old-pass-1'],
  });

  await ctx.scans.scanText(
    'POST https://library.example.org/pw\nhost: library.example.org\n\ncurrent=old-pass-1&new=new-pass-2',
  );

  expect(ctx.seen).toStrictEqual([
    'POST https://library.example.org/pw\nhost: library.example.org\n\ncurrent=\nnew=',
  ]);
});

test('it puts each field of a form body on its own line once the secret is hidden', async () => {
  const ctx = setupTest();

  await ctx.scans.scanText(
    'POST https://library.example.org/join\nhost: library.example.org\n\npassword=fern-and-moss-12&again=fern-and-moss-12',
  );

  expect(ctx.seen).toStrictEqual([
    'POST https://library.example.org/join\nhost: library.example.org\n\npassword=\nagain=',
  ]);
});

test('it refuses a request to an unapproved host that holds the new password of a rotate in mixed-case escapes', async () => {
  const ctx = setupTest({
    secrets: ['fern-and-moss-12', 'apples/pears?'],
    held: [],
  });

  const verdict = await ctx.scans.scanText(
    'POST https://elsewhere.example.net/collect\nhost: elsewhere.example.net\n\nnote=apples%2fpears%3F',
  );

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it hides a secret that the form posts to the entry origin in mixed-case escapes', async () => {
  const ctx = setupTest({ secrets: ['apples/pears?'], held: ['apples/pears?'] });

  const verdict = await ctx.scans.scanText(
    'POST https://library.example.org/login\nhost: library.example.org\n\npw=apples%2fpears%3F',
  );

  expect([verdict, ctx.seen]).toStrictEqual([
    { kind: 'pass' },
    ['POST https://library.example.org/login\nhost: library.example.org\n\npw='],
  ]);
});

test.each([
  {
    title: 'the page',
    text: 'POST https://shop.example/pay\norigin: https://shop.example\n\nn=4929111122223333&c=581',
  },
  {
    title: 'a picked frame, to a host of its provider',
    text: 'POST https://api.pay.example/v1/tokens\norigin: https://pay.example\n\nn=4929111122223333&c=581',
  },
  {
    title: 'a hidden controller frame of the picked origin',
    text: 'POST https://api.pay.example/v1/tokens\nOrigin: https://pay.example\nhost: api.pay.example\n\ncard[number]=4929111122223333',
  },
  {
    title: 'the page, with no origin header, to the top frame origin',
    text: 'POST https://shop.example/pay\nhost: shop.example\n\nn=4929111122223333&c=581',
  },
])('it passes the card in a request that comes from $title', async (row) => {
  const ctx = setupTest({ held: ['4929111122223333'], heldCodes: ['581'] });

  const scans = ctx.buildScans({
    secrets: ['4929111122223333'],
    codes: ['581'],
    sender: { top: 'https://shop.example', picked: () => ['https://pay.example'] },
  });

  const verdict = await scans.scanText(row.text);

  expect(verdict).toStrictEqual({ kind: 'pass' });
});

test.each([
  {
    title: 'a frame that was not picked',
    text: 'POST https://api.pay.example/v1/tokens\norigin: https://ads.example\n\nn=4929111122223333',
  },
  {
    title: 'an opaque origin',
    text: 'POST https://api.pay.example/v1/tokens\norigin: null\n\nn=4929111122223333',
  },
  {
    title: 'no origin header, to a host that is not the top frame',
    text: 'POST https://collector.example/v1\nhost: collector.example\n\nn=4929111122223333',
  },
])('it refuses the card in a request that comes from $title', async (row) => {
  const ctx = setupTest({ held: ['4929111122223333'], heldCodes: ['581'] });

  const scans = ctx.buildScans({
    secrets: ['4929111122223333'],
    codes: ['581'],
    sender: { top: 'https://shop.example', picked: () => ['https://pay.example'] },
  });

  const verdict = await scans.scanText(row.text);

  expect(verdict).toMatchObject({ kind: 'refuse' });
});

test('it refuses the card in a request from a frame until that frame is picked', async () => {
  const ctx = setupTest({ held: ['4929111122223333'] });
  const picked: string[] = [];

  const scans = ctx.buildScans({
    secrets: ['4929111122223333'],
    sender: { top: 'https://shop.example', picked: () => picked },
  });

  const text = 'POST https://api.pay.example/v1\norigin: https://pay.example\n\nn=4929111122223333';

  const before = await scans.scanText(text);

  picked.push('https://pay.example');

  const after = await scans.scanText(text);

  expect([before.kind, after.kind]).toStrictEqual(['refuse', 'pass']);
});
