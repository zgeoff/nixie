import { expect, test } from 'bun:test';
import { makeOwnValueFinder, makeSecretFinder } from '@heynixie/secret-scan';
import { buildKey } from '@heynixie/secret-scan/test-utils';
import { makeUnexemptScans, sortCallResult } from './run-computer-call';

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
          probeBrowserSecret: (text) =>
            Promise.resolve(secrets.stored.some((value) => text.includes(value))),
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

test.each([
  { title: 'an address supplied to the tool', browser: false, url: true, kind: 'refuse' },
  { title: 'terminal content', browser: false, url: false, kind: 'refuse' },
  { title: 'a browser navigation', browser: true, url: true, kind: 'pass' },
  { title: 'a browser form', browser: true, url: false, kind: 'pass' },
])('it returns $kind for a site token in $title', async (row) => {
  const scans = setupTest().makeScans({ own: [], stored: [] });
  const token = buildKey('hex', 32);
  const scan = row.url ? scans.scan : scans.scanText;

  const text = row.url
    ? `https://studio.test/?token=${token}`
    : `POST https://studio.test/book\n\ncsrfToken=${token}`;

  const source = row.browser ? 'browser' : undefined;

  const verdict = await scan(text, source);

  if (row.kind === 'pass') {
    expect(verdict).toStrictEqual({ kind: 'pass' });
  } else {
    expect(verdict).toStrictEqual({
      kind: 'refuse',
      reason: expect.stringContaining('generic-api-key'),
    });
  }
});

test.each(['own', 'stored'] as const)(
  'it refuses a browser form holding a known %s secret',
  async (kind) => {
    const value = 'rainy-market-square';
    const scans = setupTest().makeScans({ own: [], stored: [], [kind]: [value] });

    const verdict = await scans.scanText(
      `POST https://studio.test/book\n\nnote=${value}`,
      'browser',
    );

    expect(verdict.kind).toBe('refuse');
  },
);

test('it reports the refused navigation even if another resource was refused later', () => {
  const result = sortCallResult({
    status: 'reply',
    reply: {
      kind: 'failed',
      ok: false,
      reason: 'navigation_refused',
      message: 'blocked navigation',
    },
    refusal: 'blocked image',
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    result: {
      refusalCode: 'SECRET_REFUSED',
      result: { refused: { code: 'SECRET_REFUSED', message: 'blocked navigation' } },
    },
  });
});
