import { expect, test } from 'bun:test';
import { makeOwnValueFinder, makeSecretFinder } from '@heynixie/secret-scan';
import { buildKey } from '@heynixie/secret-scan/test-utils';
import { makeUnexemptScans } from './run-computer-call';

function setupTest() {
  return {
    makeScans: (ownValues: readonly string[]) =>
      makeUnexemptScans({
        findSecret: makeSecretFinder(() => ownValues, 8),
        findOwnSecret: makeOwnValueFinder(() => ownValues, 8),
        logger: () => {},
      }),
  };
}

test('it passes a request whose Cookie header holds a shop cart cookie that looks like a key', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans([]);
  const cart = `${buildKey('alphanumeric', 26)}%3Fkey%3D${buildKey('hex', 32)}`;

  const verdict = await scans.scanText(
    `GET https://shop.test/checkout\naccept: text/html\ncookie: cart=${cart}\n\n`,
  );

  expect(verdict).toStrictEqual({ kind: 'pass' });
});

test('it refuses a request whose Cookie header holds an own secret value', async () => {
  const ownValue = buildKey('alphanumeric', 20, 9);
  const ctx = setupTest();
  const scans = ctx.makeScans([ownValue]);

  const verdict = await scans.scanText(`GET https://shop.test/cart\ncookie: note=${ownValue}\n\n`);

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule nixie-secret), so it was not sent',
  });
});

test('it refuses a request whose address holds a key, with the same key-shaped cart cookie', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans([]);
  const cart = `${buildKey('alphanumeric', 26)}%3Fkey%3D${buildKey('hex', 32)}`;

  const verdict = await scans.scanText(
    `GET https://shop.test/cart?ref=ghp_${buildKey('alphanumeric', 36)}\ncookie: cart=${cart}\n\n`,
  );

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule github-pat), so it was not sent',
  });
});

test('it refuses a request whose body holds a key', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans([]);

  const verdict = await scans.scanText(
    `POST https://shop.test/notes\ncontent-type: text/plain\n\nghp_${buildKey('alphanumeric', 36)}`,
  );

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule github-pat), so it was not sent',
  });
});

test('it refuses a request whose other header holds a key', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans([]);

  const verdict = await scans.scanText(
    `GET https://shop.test/\nauthorization: Bearer ghp_${buildKey('alphanumeric', 36)}\n\n`,
  );

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule github-pat), so it was not sent',
  });
});
