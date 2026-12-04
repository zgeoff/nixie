import { expect, test } from 'bun:test';
import type { SecretGuard } from '@heynixie/connectors/computer';
import { redactSecretsInObject } from '../guard/redact-secrets-in-object';
import { buildFillScans } from './build-fill-scans';

function setupTest(
  facts: {
    secrets?: readonly string[];
    origins?: readonly string[];
    held?: readonly string[];
  } = {},
) {
  const seen: string[] = [];

  const scans = {
    scan: () => Promise.resolve({ kind: 'pass' as const }),
    scanText: (text: string) => {
      seen.push(text);

      return Promise.resolve({ kind: 'pass' as const });
    },
  };

  const guard: SecretGuard = {
    redactResult: (result) =>
      Promise.resolve(redactSecretsInObject(result, facts.held ?? ['fern-and-moss-12'])),
    readURLRefusal: () => Promise.resolve(null),
  };

  return {
    seen,
    scans: buildFillScans(scans, {
      secrets: facts.secrets ?? ['fern-and-moss-12'],
      origins: facts.origins ?? ['https://library.example.org'],
      guard,
    }),
  };
}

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
