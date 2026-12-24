import { expect, test } from 'bun:test';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');
  const passkey = await host.addPasskey(laptop);

  host.heard.length = 0;

  return { ...host, passkeyID: passkey.passkeyID };
}

test('it refuses to remove a passkey that something needs, says what, and ends nothing', async () => {
  const ctx = await setupTest();

  ctx.needs.set(ctx.passkeyID, ['2 locked secrets', 'the shed key']);

  const result = await ctx.act('devices.revoke-passkey', { passkeyID: ctx.passkeyID });
  const isLive = await ctx.readIsPasskeyLive(ctx.passkeyID);

  expect({ result, isLive, heard: ctx.heard }).toStrictEqual({
    result: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'needed', neededFor: ['2 locked secrets', 'the shed key'] },
    }),
    isLive: true,
    heard: [],
  });
});

test('it lists what needs a live passkey, and nothing for one that ended', async () => {
  const ctx = await setupTest();
  const phone = await ctx.signIn('Phone');
  const other = await ctx.addPasskey(phone);

  await ctx.call('devices.revoke-passkey', { passkeyID: other.passkeyID });

  ctx.needs.set(ctx.passkeyID, ['1 locked secret']);
  ctx.needs.set(other.passkeyID, ['1 locked secret']);

  const passkeys = await ctx.call('devices.list-passkeys', {});

  const neededFor = Object.fromEntries(
    passkeys.map((passkey) => [passkey.passkeyID, passkey.neededFor]),
  );

  expect(neededFor).toStrictEqual({
    [ctx.passkeyID]: ['1 locked secret'],
    [other.passkeyID]: [],
  });
});

test('it tells of the end of a passkey once, in the write that ends it', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.revoke-passkey', { passkeyID: ctx.passkeyID });
  await ctx.call('devices.revoke-passkey', { passkeyID: ctx.passkeyID });

  expect(ctx.heard).toStrictEqual([{ kind: 'ended', passkeyID: ctx.passkeyID, isLive: false }]);
});

test('it leaves the passkey live when whoever hears of its end throws', async () => {
  const ctx = await setupTest();

  ctx.failHearing('ended');

  const result = await ctx.act('devices.revoke-passkey', { passkeyID: ctx.passkeyID });
  const isLive = await ctx.readIsPasskeyLive(ctx.passkeyID);

  expect({ kind: result.kind, isLive }).toStrictEqual({ kind: 'failed', isLive: true });
});
