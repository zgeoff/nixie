import { expect, test } from 'bun:test';
import { buildFillScans } from './build-fill-scans';

function setupTest() {
  const seen: string[] = [];

  const scans = {
    scan: () => Promise.resolve({ kind: 'pass' as const }),
    scanText: (text: string) => {
      seen.push(text);

      return Promise.resolve({ kind: 'pass' as const });
    },
  };

  return {
    seen,
    scans: buildFillScans(scans, ['fern-and-moss-12'], ['https://library.example.org']),
  };
}

test('it hides the entry secret from the scan of a request to the entry origin', async () => {
  const ctx = setupTest();

  await ctx.scans.scanText(
    'POST https://library.example.org/login\nhost: library.example.org\n\npassword=fern-and-moss-12',
  );

  expect(ctx.seen).toStrictEqual([
    'POST https://library.example.org/login\nhost: library.example.org\n\npassword=',
  ]);
});

test('it leaves the text of a request to another host whole for the scan', async () => {
  const ctx = setupTest();

  await ctx.scans.scanText(
    'POST https://elsewhere.example.net/login\nhost: elsewhere.example.net\n\npassword=fern-and-moss-12',
  );

  expect(ctx.seen).toStrictEqual([
    'POST https://elsewhere.example.net/login\nhost: elsewhere.example.net\n\npassword=fern-and-moss-12',
  ]);
});

test('it hides the entry secret from the scan of a proxy copy of a request to the entry origin', async () => {
  const ctx = setupTest();

  await ctx.scans.scanText(
    'Host: library.example.org\nContent-Length: 20\n\npassword=fern-and-moss-12',
  );

  expect(ctx.seen).toStrictEqual(['Host: library.example.org\nContent-Length: 20\n\npassword=']);
});

test('it hides a secret that the form posts percent-encoded to the entry origin', async () => {
  const seen: string[] = [];

  const scans = buildFillScans(
    {
      scan: () => Promise.resolve({ kind: 'pass' as const }),
      scanText: (text: string) => {
        seen.push(text);

        return Promise.resolve({ kind: 'pass' as const });
      },
    },
    ['Ab#c d&e'],
    ['https://library.example.org'],
  );

  await scans.scanText(
    'POST https://library.example.org/login\nhost: library.example.org\n\nold=Ab%23c%20d%26e&new=Ab%23c+d%26e',
  );

  expect(seen).toStrictEqual([
    'POST https://library.example.org/login\nhost: library.example.org\n\nold=\nnew=',
  ]);
});

test('it hides each of the secrets of a call that posts two', async () => {
  const seen: string[] = [];

  const scans = buildFillScans(
    {
      scan: () => Promise.resolve({ kind: 'pass' as const }),
      scanText: (text: string) => {
        seen.push(text);

        return Promise.resolve({ kind: 'pass' as const });
      },
    },
    ['old-pass-1', 'new-pass-2'],
    ['https://library.example.org'],
  );

  await scans.scanText(
    'POST https://library.example.org/pw\nhost: library.example.org\n\ncurrent=old-pass-1&new=new-pass-2',
  );

  expect(seen).toStrictEqual([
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
