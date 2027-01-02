import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { isSignedBy } from '../made/test-utils/is-signed-by.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { buildTestBrowsers } from '../test-utils/build-test-browsers.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import { secrets } from './secrets.ts';

// A kiosk that sends passwords to its shop, types some there, and signs with key pairs.
async function setupTest() {
  const sent: string[] = [];

  const network = buildPlainNetwork({
    send: (_url, init) => {
      sent.push(new Headers(init.headers).get('authorization') ?? '');

      return Promise.resolve(new Response(''));
    },
  });

  const alsoKnown = new Set<string>();

  const create = () => {
    const service = secrets.create({
      browsers: buildTestBrowsers(),
      alsoKnown,
      keyHolder: {
        feature: 'kiosk',
        howToOpen: 'Open it with the key under the pot.',
        readKey: () => Promise.resolve(null),
        takeKey: () => false,
        dropKeys: () => {},
      },
    });

    const kit = defineFeature<object>()({
      name: 'kiosk',
      subjects: {},
      migrations: [],
      uses: {
        passwords: secrets.use({
          type: 'password',
          isRevealable: true,
          sites: {
            origins: ['https://shop.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        }),
        typed: secrets.sealable.use({
          type: 'typed',
          isRevealable: true,
          sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        }),
        signs: secrets.use({ type: 'sign' }),
      },
    });

    return { uses: kit.uses, service, feature: kit.feature({ operations: {} }) };
  };

  const first = create();

  const host = await startTestHost({ features: [first.feature], services: [first.service] });

  return {
    ...first,
    host,
    writePorts: host.host.writePorts,
    readPorts: host.host.readPorts,
    create,
    sent,
    web: openWorkWeb(withSecrets(network, first.service.unsealing), ['https://shop.test']),
    reveal: async (ref: string) => {
      const shown = await host.capability().actByName('secrets.reveal', { ref });

      return shown.kind === 'done' ? shown.value : shown.kind;
    },
  };
}

test('it makes a password that goes out to its site and that you can reveal', async () => {
  const ctx = await setupTest();

  const kept = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'Tide shop', make: { maxLength: 20 } }),
  );

  await ctx.web.fetch('https://shop.test/orders', { secret: ctx.uses.passwords.seal(kept.ref) });

  const shown = await ctx.reveal(kept.ref);

  const password = ctx.sent[0]?.replace('Bearer ', '');

  expect({ kept, length: password?.length, shown }).toStrictEqual({
    kept: { ref: expect.any(String), publicKey: null, isTooShortToScrub: false },
    length: 20,
    shown: { value: password },
  });
});

test('it scrubs a password that it made from a text', async () => {
  const ctx = await setupTest();

  const kept = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'Tide shop', shortID: 'acc_7k2d', make: {} }),
  );

  await ctx.web.fetch('https://shop.test/orders', { secret: ctx.uses.passwords.seal(kept.ref) });

  const password = ctx.sent[0]?.replace('Bearer ', '');

  expect(ctx.service.scrubText(`it is ${password}`)).toBe('it is [password removed: acc_7k2d]');
});

test('it makes a new password in place of the one it kept', async () => {
  const ctx = await setupTest();

  const kept = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'Tide shop', value: 'sow-deep-at-dawn' }),
  );

  await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { ref: kept.ref, make: { symbols: false } }),
  );

  const shown = await ctx.reveal(kept.ref);

  expect(shown).toStrictEqual({
    value: expect.stringMatching(/^[A-Za-z0-9]{24}$/u),
  });
});

test('it signs with a key pair so that its public half accepts the signature, after a restart too', async () => {
  const ctx = await setupTest();

  const bytes = Buffer.from('water the beans');

  const pair = await ctx.writePorts((wired) =>
    ctx.uses.signs.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  const next = ctx.create();

  await ctx.host.restart([next.feature], [next.service]);

  const signature = await next.uses.signs.sign(pair.ref, bytes);

  invariant(pair.publicKey !== null, 'a key pair has a public half');

  expect(isSignedBy(pair.publicKey, bytes, signature)).toBe(true);
});

test('it lists a key pair with no site, even where its feature has some', async () => {
  const ctx = await setupTest();

  const pair = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  const list = await ctx.readPorts((wired) => ctx.uses.passwords.list({ wired }));

  expect(list.kept).toStrictEqual([
    {
      ref: pair.ref,
      label: 'web push',
      sites: null,
      isEnded: false,
      isTooShortToScrub: false,
      fingerprint: null,
      keyID: null,
    },
  ]);
});

test('it never reveals, sends, locks or replaces a key pair', async () => {
  const ctx = await setupTest();

  const pair = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  const typed = await ctx.writePorts((wired) =>
    ctx.uses.typed.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  const shown = await ctx.reveal(pair.ref);

  const tried = await Promise.allSettled([
    ctx.web.fetch('https://shop.test/orders', { secret: ctx.uses.passwords.seal(pair.ref) }),
    ctx.writePorts((wired) =>
      ctx.uses.typed.sealUnder({ wired }, [typed.ref], {
        keyID: 'key-1',
        key: new Uint8Array(32).fill(7),
      }),
    ),
    ctx.writePorts((wired) =>
      ctx.uses.passwords.put({ wired }, { ref: pair.ref, value: 'sow-deep-at-dawn' }),
    ),
  ]);

  expect({ shown, sent: ctx.sent, tried }).toStrictEqual({
    shown: 'refused',
    sent: [],
    tried: [
      { status: 'rejected', reason: expect.any(SecretRefusedError) },
      { status: 'rejected', reason: expect.any(SecretRefusedError) },
      { status: 'rejected', reason: expect.any(SecretRefusedError) },
    ],
  });
});

test('it refuses to sign with a key pair once it is removed, and keeps nothing of it', async () => {
  const ctx = await setupTest();

  const pair = await ctx.writePorts((wired) =>
    ctx.uses.signs.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  await ctx.writePorts((wired) => ctx.uses.signs.remove({ wired }, pair.ref));

  const payloads = await ctx.host.readKindPayloads('secrets.secret-stored');
  const signed = await toSettledResult(ctx.uses.signs.sign(pair.ref, new Uint8Array(1)));

  expect({ isKept: JSON.stringify(payloads).includes('signingKey'), signed }).toMatchObject({
    isKept: false,
    signed: {
      status: 'rejected',
      reason: { message: 'there is no key pair to sign with', why: 'missing' },
    },
  });
});

test('it refuses to sign with a password, and with the key pair of another type', async () => {
  const ctx = await setupTest();

  const kept = await ctx.writePorts((wired) =>
    ctx.uses.passwords.put({ wired }, { label: 'Tide shop', value: 'sow-deep-at-dawn' }),
  );

  const pair = await ctx.writePorts((wired) =>
    ctx.uses.signs.put({ wired }, { label: 'web push', make: 'key-pair' }),
  );

  const tried = await Promise.allSettled([
    ctx.uses.passwords.sign(kept.ref, new Uint8Array(1)),
    ctx.uses.passwords.sign(pair.ref, new Uint8Array(1)),
  ]);

  expect(tried).toMatchObject([
    { status: 'rejected', reason: { message: 'there is no key pair to sign with' } },
    { status: 'rejected', reason: { message: 'there is no such password' } },
  ]);
});
