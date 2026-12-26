import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { startSealingHost } from '../test-utils/start-sealing-host.ts';

async function setupTest() {
  const shed = await startSealingHost();

  return {
    ...shed,
    first: { keyID: 'key-1', key: new Uint8Array(32).fill(7) },
    second: { keyID: 'key-2', key: new Uint8Array(32).fill(9) },
    put: async (value: string) => {
      const kept = await shed.write((tx) => shed.passwords.put(tx, { value, label: 'door' }));

      return kept.ref;
    },
  };
}

test('it seals a value under the key it is given, and the scrub knows it no more', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  const before = ctx.service.scrubText('sow-deep-at-dawn');

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [ref], ctx.first));

  expect({
    before,
    after: ctx.service.scrubText('sow-deep-at-dawn'),
    keyID: await ctx.readKeyID(ref),
    isInStore: await ctx.readIsInStore('sow-deep-at-dawn'),
  }).toStrictEqual({
    before: '[secret removed]',
    after: 'sow-deep-at-dawn',
    keyID: 'key-1',
    isInStore: false,
  });
});

test('it scrubs nothing of a sealed value with parts, but what another kept secret still holds', async () => {
  const ctx = await setupTest();

  const parts = { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } } as const;

  const door = await ctx.write((tx) =>
    ctx.passwords.put(tx, {
      value: '{"serial":"shed-pass-71","pin":"4821"}',
      label: 'door',
      sites: {
        origins: ['https://shed.test'],
        methods: [],
        placement: { kind: 'typed', parts },
      },
    }),
  );

  await ctx.put('shed-pass-71');

  const text = 'shed-pass-71, PIN 4821, {"serial":"shed-pass-71","pin":"4821"}';
  const before = ctx.service.scrubText(text);

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [door.ref], ctx.first));

  expect({
    before,
    after: ctx.service.scrubText(text),
    isInStore: await ctx.readIsInStore('4821'),
  }).toStrictEqual({
    before: '[secret removed], PIN [secret removed], [secret removed]',
    after: '[secret removed], PIN 4821, {"serial":"[secret removed]","pin":"4821"}',
    isInStore: false,
  });
});

test('it seals none of several secrets when one of them goes in a request', async () => {
  const ctx = await setupTest();
  const door = await ctx.put('sow-deep-at-dawn');

  const gate = await ctx.write((tx) =>
    ctx.passwords.put(tx, {
      value: 'gate-key-in-a-header',
      label: 'gate',
      sites: {
        origins: ['https://shed.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
    }),
  );

  const tried = await toSettledResult(
    ctx.write((tx) => ctx.passwords.sealUnder(tx, [door, gate.ref], ctx.first)),
  );

  expect({
    tried,
    keyIDs: [await ctx.readKeyID(door), await ctx.readKeyID(gate.ref)],
  }).toMatchObject({
    tried: {
      status: 'rejected',
      reason: { message: 'only a secret that nixie types into a page can be sealed' },
    },
    keyIDs: [null, null],
  });
});

test('it opens every secret under a key again, and none under another key', async () => {
  const ctx = await setupTest();
  const door = await ctx.put('sow-deep-at-dawn');
  const gate = await ctx.put('water-the-beans');

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [door], ctx.first));
  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [gate], ctx.second));
  await ctx.write((tx) => ctx.passwords.unseal(tx, ctx.first));

  expect({
    keyIDs: [await ctx.readKeyID(door), await ctx.readKeyID(gate)],
    scrubbed: ctx.service.scrubText('sow-deep-at-dawn, water-the-beans'),
  }).toStrictEqual({
    keyIDs: [null, 'key-2'],
    scrubbed: '[secret removed], water-the-beans',
  });
});

test('it changes nothing when the bytes of the key are not the ones that sealed', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [ref], ctx.first));

  const tried = await toSettledResult(
    ctx.write((tx) => ctx.passwords.unseal(tx, { ...ctx.second, keyID: 'key-1' })),
  );

  expect({ tried: tried.status, keyID: await ctx.readKeyID(ref) }).toStrictEqual({
    tried: 'rejected',
    keyID: 'key-1',
  });
});

test.each([
  ['no key', []],
  ['another key', [{ keyID: 'key-2', key: new Uint8Array(32).fill(9) }]],
])('it refuses to replace a sealed value with %s, and keeps it', async (_name, given) => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [ref], ctx.first));

  const tried = await toSettledResult(
    ctx.write((tx) => ctx.passwords.put(tx, { ref, value: 'water-the-beans' }, ...given)),
  );

  await ctx.write((tx) => ctx.passwords.unseal(tx, ctx.first));

  expect({
    tried: tried.status,
    isKept: ctx.service.scrubText('sow-deep-at-dawn') === '[secret removed]',
  }).toStrictEqual({ tried: 'rejected', isKept: true });
});

test('it keeps a new value of a sealed secret sealed under its key', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.write((tx) => ctx.passwords.sealUnder(tx, [ref], ctx.first));
  await ctx.write((tx) => ctx.passwords.put(tx, { ref, value: 'water-the-beans' }, ctx.first));

  expect({
    keyID: await ctx.readKeyID(ref),
    isInStore: await ctx.readIsInStore('water-the-beans'),
    scrubbed: ctx.service.scrubText('water-the-beans'),
  }).toStrictEqual({ keyID: 'key-1', isInStore: false, scrubbed: 'water-the-beans' });
});

test('it refuses to seal a new key pair, and keeps none', async () => {
  const ctx = await setupTest();

  const tried = ctx.write((tx) =>
    ctx.passwords.put(tx, { make: 'key-pair', label: 'gate' }, ctx.first),
  );

  await expect(tried).rejects.toThrow('a key pair can’t be sealed');

  const list = await ctx.host.host.readPorts((wired) => ctx.passwords.list({ wired }));

  expect(list.kept).toStrictEqual([]);
});
