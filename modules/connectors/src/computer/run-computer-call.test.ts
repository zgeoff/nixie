import { expect, test } from 'bun:test';
import { makeOwnValueFinder, makeSecretFinder } from '@heynixie/secret-scan';
import { buildKey } from '@heynixie/secret-scan/test-utils';
import { makeUnexemptScans } from './run-computer-call';

interface TestSecrets {
  readonly own: readonly string[];
  readonly stored: readonly string[];
}

function setupTest() {
  return {
    makeScans: (secrets: TestSecrets) =>
      makeUnexemptScans({
        findSecret: makeSecretFinder(() => secrets.own, 8),
        findOwnSecret: makeOwnValueFinder(() => secrets.own, 8),
        logger: () => {},
        readGuard: () => ({
          readScrubber: () =>
            Promise.resolve((text: string) =>
              secrets.stored.reduce((scrubbed, value) => scrubbed.replaceAll(value, '[S1]'), text),
            ),
          readURLRefusal: () => Promise.resolve(null),
        }),
      }),
  };
}

test('it passes a browser Cookie header that holds a shop cart cookie that looks like a key', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans({ own: [], stored: [] });
  const cart = `${buildKey('alphanumeric', 26)}%3Fkey%3D${buildKey('hex', 32)}`;

  const verdict = await scans.scanCookies(`cookie: theme=dark; cart=${cart}`);

  expect(verdict).toStrictEqual({ kind: 'pass' });
});

test('it refuses a browser Cookie header that holds an own secret value', async () => {
  const ownValue = buildKey('alphanumeric', 20, 9);
  const ctx = setupTest();
  const scans = ctx.makeScans({ own: [ownValue], stored: [] });

  const verdict = await scans.scanCookies(`cookie: note=${ownValue}`);

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule nixie-secret), so it was not sent',
  });
});

test('it refuses a browser Cookie header that holds a stored secret of any shape', async () => {
  const ctx = setupTest();
  const scans = ctx.makeScans({ own: [], stored: ['plum-orchard-gate'] });

  const verdict = await scans.scanCookies('cookie: note=plum-orchard-gate');

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request’s cookies hold a stored secret, so it was not sent',
  });
});

test.each([
  ['first', (cookie: string) => `${cookie}\nhost: shop.test\n\n`],
  ['after another header', (cookie: string) => `host: shop.test\n${cookie}\n\n`],
])(
  'it refuses request text that holds a key in a Cookie header that comes %s',
  async (_position, buildText) => {
    const ctx = setupTest();
    const scans = ctx.makeScans({ own: [], stored: [] });

    const verdict = await scans.scanText(
      buildText(`cookie: id=ghp_${buildKey('alphanumeric', 36)}`),
    );

    expect(verdict).toStrictEqual({
      kind: 'refuse',
      reason: 'the request holds a secret (rule github-pat), so it was not sent',
    });
  },
);

test.each([
  ['address', `GET https://shop.test/cart?ref=ghp_${buildKey('alphanumeric', 36)}\n\n`],
  [
    'body',
    `POST https://shop.test/notes\ncontent-type: text/plain\n\nghp_${buildKey('alphanumeric', 36)}`,
  ],
  [
    'Authorization header',
    `GET https://shop.test/\nauthorization: Bearer ghp_${buildKey('alphanumeric', 36)}\n\n`,
  ],
])('it refuses request text whose %s holds a key', async (_part, text) => {
  const ctx = setupTest();
  const scans = ctx.makeScans({ own: [], stored: [] });

  const verdict = await scans.scanText(text);

  expect(verdict).toStrictEqual({
    kind: 'refuse',
    reason: 'the request holds a secret (rule github-pat), so it was not sent',
  });
});
