import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startLocksTransport } from '../test-utils/start-locks-transport.ts';

function setupTest() {
  return startLocksTransport({ hasLocks: true });
}

test.each([
  ['opens a lock', 'shed.open', { lockID: 'lock-1', sealedKey: 'sealed-1' }],
  ['changes the lock', 'shed.rekey', null],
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
      lock: { salt: 'c2FsdA', copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }], opens },
    });
  },
);

test('#askTap gives no salt for an act that has to do with no lock', async () => {
  const ctx = setupTest();

  const asked = await ctx.laptop.client.session.askTap({
    purpose: { kind: 'act', operation: 'shed.sweep', input: {} },
  });

  invariant(asked.kind === 'asked', 'a passkey can answer');

  expect({ extensions: asked.options.extensions, lock: asked.lock }).toStrictEqual({
    extensions: undefined,
    lock: null,
  });
});

test('#askTap gives the salt and the copies of the lock for a tap that adds a passkey', async () => {
  const ctx = setupTest();

  const asked = await ctx.laptop.client.session.askTap({ purpose: { kind: 'add-passkey' } });

  expect({ asked, calls: ctx.locks.calls }).toStrictEqual({
    asked: {
      kind: 'asked',
      options: expect.objectContaining({ extensions: { prf: { eval: { first: 'c2FsdA' } } } }),
      passkeys: [{ credentialID: 'passkey-1', passkeyID: 'passkey-1' }],
      lock: {
        salt: 'c2FsdA',
        copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
        opens: null,
      },
    },
    calls: [{ kind: 'read' }],
  });
});

test.each([
  ['the salt of the lock', true, 'c2FsdA'],
  ['no salt while nothing can be locked', false, null],
])('#beginPasskey asks the devices service with %s', async (_what, hasLocks, salt) => {
  const ctx = startLocksTransport({ hasLocks });

  await ctx.laptop.client.session.beginPasskey({ by: { kind: 'sign-in-code' }, endsOthers: false });

  expect(ctx.sessions.passkeyRequests).toStrictEqual([
    { sessionID: ctx.laptop.sessionID, by: { kind: 'sign-in-code' }, endsOthers: false, salt },
  ]);
});

test('#finishPasskey passes on the copy of the key that the browser made, and null for none', async () => {
  const ctx = setupTest();
  const made = { response: {}, label: null };
  const lockCopy = { publicKeyDigest: 'digest-1', copy: 'copy-2' };

  await ctx.laptop.client.session.finishPasskey({ ...made, clientActionID: 'press-1', lockCopy });
  await ctx.laptop.client.session.finishPasskey({ ...made, clientActionID: 'press-2' });

  expect(ctx.sessions.passkeyRequests).toStrictEqual([
    { ...made, sessionID: ctx.laptop.sessionID, clientActionID: 'press-1', lockCopy },
    { ...made, sessionID: ctx.laptop.sessionID, clientActionID: 'press-2', lockCopy: null },
  ]);
});

test('#readLock gives the lock to your own browser', async () => {
  const ctx = setupTest();

  const lock = await ctx.laptop.client.session.readLock({});

  expect(lock).toStrictEqual({
    salt: 'c2FsdA',
    publicKey: 'public-key-1',
    publicKeyDigest: 'digest-1',
    copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
    recoveryCopy: 'recovery-copy-1',
    recoveryVersion: 1,
    locked: 2,
  });
});

test('#readLock gives null in a nixie where nothing can be locked', async () => {
  const ctx = startLocksTransport({ hasLocks: false });

  const lock = await ctx.laptop.client.session.readLock({});

  expect(lock).toBeNull();
});

test('#readLock refuses a locked browser with SESSION_LOCKED, and reads nothing', async () => {
  const ctx = setupTest();

  ctx.sessions.lock(ctx.laptop.sessionID);

  const failure = await ctx.laptop.client.session.readLock({}).catch((error: unknown) => error);

  expect({ failure, calls: ctx.locks.calls }).toStrictEqual({
    failure: expect.objectContaining({ code: 'SESSION_LOCKED' }),
    calls: [],
  });
});

test('#readLock refuses a session of another kind with FORBIDDEN, and reads nothing', async () => {
  const ctx = setupTest();
  const screen = ctx.signIn('screen');

  const failure = await screen.client.session.readLock({}).catch((error: unknown) => error);

  expect({ failure, calls: ctx.locks.calls }).toStrictEqual({
    failure: expect.objectContaining({ code: 'FORBIDDEN' }),
    calls: [],
  });
});
