import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { WorkerContext } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildRecordedSend } from '../test-utils/build-recorded-send.ts';
import { parseSecretRef, secretsFor } from './secrets-for.ts';
import type { ReadWork, SecretRef, SecretsScope, SecretsTables } from './types.ts';

type LockerTables = SecretsTables<'locker', 'secret'>;

async function setupTest() {
  const scrub = createSecretScrub();
  const secrets = secretsFor<LockerTables>()({ owner: 'locker', type: 'secret', scrub });

  const kit = defineFeature<LockerTables>()({
    name: 'locker',
    subjects: { secret: { shortIDPrefix: 'sec', forget: 'plain' } },
    migrations: [...secrets.migrations],
  });

  const add = kit.operation({
    description: 'Adds a secret to the locker.',
    input: z.object({ value: z.string(), label: z.string() }),
    output: z.object({ ref: z.string() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Add the secret ${input.label}.`, fields: [] }),
    apply: async (tx, input) => {
      const head = await secrets.create(tx, input.value, { label: input.label });

      return done({ ref: head.ref });
    },
  });

  const locker = kit.feature({
    operations: { 'locker.add': add },
    projections: [kit.projection(secrets.projection)],
  });

  const testHost = await startTestHost({ features: [locker], startMs: 1000 });

  const recorded = buildRecordedSend([new Response('ok'), new Response('ok')]);

  return {
    ...testHost,
    scrub,
    recorded,
    create: (value: string, label: string) =>
      testHost.write(locker, (tx) => secrets.create(tx, value, { label })),
    addAsOwner: (value: string, label: string) =>
      testHost.capability().actByName('locker.add', { value, label }),
    replace: (ref: SecretRef, value: string, base: number) =>
      testHost.write(locker, (tx) => secrets.replace(tx, ref, value, { base })),
    list: () => testHost.read(locker, (tx) => secrets.list(tx)),
    readAudit: (ref: SecretRef) =>
      testHost.read(locker, (tx) =>
        tx.db
          .selectFrom('locker_secret_audit')
          .select(['version', 'change', 'at_ms', 'actor_id'])
          .where('ref', '=', ref)
          .orderBy('version')
          .execute(),
      ),
    withdraw: (ref: SecretRef) => testHost.write(locker, (tx) => secrets.withdraw(tx, ref)),
    readKeptVersion: (ref: SecretRef) =>
      testHost.read(locker, (tx) => secrets.readKeptVersion(tx, ref)),
    readSource: (ref: SecretRef) =>
      secrets.source(ref, (work) => testHost.read(locker, work)).read(new AbortController().signal),
    readAfterRestart: async (ref: SecretRef) => {
      const next = await testHost.restart();

      return secrets
        .source(ref, (work) => next.read(locker, work))
        .read(new AbortController().signal);
    },
    makeFetch: (ref: SecretRef) =>
      makeBoundFetch({
        pickBinding: () => ({
          kind: 'fits',
          binding: {
            origins: ['https://seeds.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        }),
        source: secrets.source(ref, (work) => testHost.read(locker, work)),
        send: recorded.send,
        scrub: createSecretScrub(),
      }),
  };
}

test('it creates a secret at version 1 and lists its label, never its value', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const list = await ctx.list();

  expect({ head, list }).toStrictEqual({
    head: {
      ref: expect.any(String),
      label: 'seed shop',
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
    list: [
      {
        ref: head.ref,
        label: 'seed shop',
        version: 1,
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        isKeyPair: false,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
  });
});

test('it sends a stored secret through a bound fetch over its source', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.makeFetch(head.ref)('https://seeds.test/packets');

  expect(ctx.recorded.requests[0]?.headers['authorization']).toBe('Bearer trowel-token-1');
});

test('it replaces a secret made from the current version, and the source reads the new value', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const replaced = await ctx.replace(head.ref, 'trowel-token-2', 1);
  const read = await ctx.readSource(head.ref);

  expect({ replaced, read }).toStrictEqual({
    replaced: { kind: 'applied', version: 2 },
    read: { kind: 'present', value: 'trowel-token-2' },
  });
});

test('it refuses a replace made from an older version, and keeps the newer value', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const stale = await ctx.replace(head.ref, 'trowel-token-old', 1);
  const read = await ctx.readSource(head.ref);

  expect({ stale, read }).toStrictEqual({
    stale: { kind: 'stale', current: 2 },
    read: { kind: 'present', value: 'trowel-token-2' },
  });
});

test('it returns missing for a replace of a secret it never stored', async () => {
  const ctx = await setupTest();
  const replaced = await ctx.replace(parseSecretRef('no-such-ref'), 'trowel-token-2', 1);

  expect(replaced).toStrictEqual({ kind: 'missing' });
});

test('#readKeptVersion reads the version of a replaced secret', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const version = await ctx.readKeptVersion(head.ref);

  expect(version).toBe(2);
});

test('#readKeptVersion reads a withdrawn secret as null', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.withdraw(head.ref);

  const version = await ctx.readKeptVersion(head.ref);

  expect(version).toBeNull();
});

test('#readKeptVersion reads a secret it never stored as null', async () => {
  const ctx = await setupTest();
  const version = await ctx.readKeptVersion(parseSecretRef('no-such-ref'));

  expect(version).toBeNull();
});

test('it reads a secret it never stored as missing', async () => {
  const ctx = await setupTest();
  const read = await ctx.readSource(parseSecretRef('no-such-ref'));

  expect(read).toStrictEqual({ kind: 'missing' });
});

test('it leaves one audit line per change, with the actor and the time', async () => {
  const ctx = await setupTest();

  await ctx.addAsOwner('trowel-token-1', 'seed shop');

  const [head] = await ctx.list();

  const ref = head?.ref ?? parseSecretRef('no-such-ref');

  ctx.clock.advance(5000);

  await ctx.replace(ref, 'trowel-token-2', 1);

  const audit = await ctx.readAudit(ref);

  expect(audit).toStrictEqual([
    { version: 1, change: 'created', at_ms: 1000, actor_id: 'owner' },
    { version: 2, change: 'replaced', at_ms: 6000, actor_id: 'system/locker' },
  ]);
});

test('it keeps each value and its label sealed, so the store file never holds them in the clear', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect({
    first: text.includes('trowel-token-1'),
    second: text.includes('trowel-token-2'),
    label: text.includes('seed shop'),
  }).toStrictEqual({ first: false, second: false, label: false });
});

test('it refuses an empty value', async () => {
  const ctx = await setupTest();

  const created = ctx.create('', 'seed shop');

  await expect(created).rejects.toThrow('a secret value is never empty');
});

test('it keeps a value taken in through an operation out of the store file in the clear', async () => {
  const ctx = await setupTest();

  await ctx.addAsOwner('trowel-token-1', 'seed shop');

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect(text.includes('trowel-token-1')).toBe(false);
});

test('it takes the read a worker gets as the read behind a source', () => {
  type LockerScope = SecretsScope<'locker', 'secret', LockerTables>;

  expectTypeOf<WorkerContext<LockerScope>['read']>().toExtend<ReadWork<LockerScope>>();
});

test('it keeps the label of a secret across a replace', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const list = await ctx.list();

  expect(list).toStrictEqual([
    {
      ref: head.ref,
      label: 'seed shop',
      version: 2,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
  ]);
});

test('it scrubs a value created through an operation before any request reads it', async () => {
  const ctx = await setupTest();

  await ctx.addAsOwner('trowel-token-1', 'seed shop');

  expect(ctx.scrub.scrubText('the token is trowel-token-1')).toBe('the token is [secret removed]');
});

test('it scrubs a replacing value before any request reads it', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  expect(ctx.scrub.scrubText('now trowel-token-2')).toBe('now [secret removed]');
});

test('it reads the current value back after a host restart', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const read = await ctx.readAfterRestart(head.ref);

  expect(read).toStrictEqual({ kind: 'present', value: 'trowel-token-2' });
});

test('it forgets the replaced version on the real host, so its value leaves the store file', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);
  await ctx.store.scrub();

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect({
    old: text.includes('trowel-token-1'),
    audit: await ctx.readAudit(head.ref),
  }).toStrictEqual({
    old: false,
    audit: [
      { version: 1, change: 'created', at_ms: 1000, actor_id: 'system/locker' },
      { version: 2, change: 'replaced', at_ms: 1000, actor_id: 'system/locker' },
    ],
  });
});
