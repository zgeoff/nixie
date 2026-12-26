import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTapKeysTransport } from '../test-utils/start-tap-keys-transport.ts';

function setupTest() {
  return startTapKeysTransport({ hasTapKeys: true });
}

test.each([
  ['takes a key', 'shed.open', { opens: { keyID: 'key-1', sealedKey: 'sealed-1' } }],
  ['takes the copies alone', 'shed.rekey', {}],
])(
  '#askTap gives the salt and what the browser needs for an act that %s',
  async (_what, operation, opens) => {
    const ctx = setupTest();

    const asked = await ctx.laptop.client.session.askTap({
      purpose: { kind: 'act', operation, input: {} },
    });

    expect(asked).toStrictEqual({
      kind: 'asked',
      options: expect.objectContaining({ extensions: { prf: { eval: { first: 'c2FsdA' } } } }),
      passkeys: [{ credentialID: 'passkey-1', passkeyID: 'passkey-1' }],
      tapKey: {
        salt: 'c2FsdA',
        copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
        ...opens,
      },
    });
  },
);

test('#askTap gives no salt and no key to open for an act that takes none', async () => {
  const ctx = setupTest();

  const asked = await ctx.laptop.client.session.askTap({
    purpose: { kind: 'act', operation: 'shed.sweep', input: {} },
  });

  invariant(asked.kind === 'asked', 'a passkey can answer');

  expect([asked.options.extensions, 'tapKey' in asked]).toStrictEqual([undefined, false]);
});

test('#askTap gives the salt and the copies for a tap that adds a passkey', async () => {
  const ctx = setupTest();

  const asked = await ctx.laptop.client.session.askTap({ purpose: { kind: 'add-passkey' } });

  expect({ asked, calls: ctx.tapKeys.calls }).toStrictEqual({
    asked: {
      kind: 'asked',
      options: expect.objectContaining({ extensions: { prf: { eval: { first: 'c2FsdA' } } } }),
      passkeys: [{ credentialID: 'passkey-1', passkeyID: 'passkey-1' }],
      tapKey: { salt: 'c2FsdA', copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }] },
    },
    calls: [{ kind: 'read-copies' }],
  });
});

test('#askTap leaves the salt and the key out for a tap that adds a passkey where no key goes with a tap', async () => {
  const ctx = startTapKeysTransport({ hasTapKeys: false });

  const asked = await ctx.laptop.client.session.askTap({ purpose: { kind: 'add-passkey' } });

  invariant(asked.kind === 'asked', 'a passkey can answer');

  expect([asked.options.extensions, 'tapKey' in asked]).toStrictEqual([undefined, false]);
});

test.each([
  ['the salt that the copies take', true, { salt: 'c2FsdA' }],
  ['no salt where no key goes with a tap', false, {}],
])('#beginPasskey asks the devices service with %s', async (_what, hasTapKeys, salt) => {
  const ctx = startTapKeysTransport({ hasTapKeys });

  await ctx.laptop.client.session.beginPasskey({ by: { kind: 'sign-in-code' }, endsOthers: false });

  expect(ctx.sessions.passkeyRequests).toStrictEqual([
    { sessionID: ctx.laptop.sessionID, by: { kind: 'sign-in-code' }, endsOthers: false, ...salt },
  ]);
});

test('#finishPasskey passes on the copy of the key that the browser made, and nothing for none', async () => {
  const ctx = setupTest();
  const made = { response: {}, label: null };
  const keyCopy = { publicKeyDigest: 'digest-1', copy: 'copy-2' };

  await ctx.laptop.client.session.finishPasskey({ ...made, clientActionID: 'press-1', keyCopy });
  await ctx.laptop.client.session.finishPasskey({ ...made, clientActionID: 'press-2' });

  expect(ctx.sessions.passkeyRequests).toStrictEqual([
    { ...made, sessionID: ctx.laptop.sessionID, clientActionID: 'press-1', keyCopy },
    { ...made, sessionID: ctx.laptop.sessionID, clientActionID: 'press-2' },
  ]);
});
