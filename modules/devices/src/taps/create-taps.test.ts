import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');
  const passkey = await host.addPasskey(laptop);

  const sow = { kind: 'act', operation: 'garden.sow', inputDigest: 'digest-1' } as const;

  // Answers a tap as a browser does, for the act unless the test names another purpose.
  const answer = async (
    flags: Parameters<typeof passkey.authenticator.assert>[1] = {},
    sessionID = laptop,
  ) => {
    const asked = await host.ask(sessionID, sow);

    return passkey.authenticator.assert(asked, flags);
  };

  const verify = (evidence: unknown, sessionID = laptop) =>
    host.device().taps.verify({ sessionID, purpose: sow, evidence });

  return {
    ...host,
    laptop,
    passkey,
    sow,
    answer,
    verify,

    // Taps for the act, and says that the act was newly done.
    tapAndDo: async () => {
      const secondEvidence = await answer();
      const tap = await verify(secondEvidence);

      invariant(tap.kind === 'tapped', 'the passkey answers');

      await tap.settle(true);
    },
    readWindow: (sessionID = laptop) => host.device().taps.readWindow(sessionID),
  };
}

test('it asks for a tap of any live passkey at the address nixie is served on', async () => {
  const ctx = await setupTest();
  const asked = await ctx.device().taps.ask({ sessionID: ctx.laptop, purpose: ctx.sow });

  expect(asked).toStrictEqual({
    kind: 'asked',
    options: expect.objectContaining({
      challenge: expect.any(String),
      rpId: 'nixie.example',
      allowCredentials: [expect.objectContaining({ id: ctx.passkey.authenticator.credentialID })],
      userVerification: 'required',
      timeout: 300_000,
    }),
    passkeys: [
      {
        credentialID: ctx.passkey.authenticator.credentialID,
        passkeyID: ctx.passkey.passkeyID,
      },
    ],
  });
});

test('it says that there is no passkey once the last one was removed', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.revoke-passkey', { passkeyID: ctx.passkey.passkeyID });

  const asked = await ctx.device().taps.ask({ sessionID: ctx.laptop, purpose: ctx.sow });
  const hasPasskey = await ctx.device().taps.readHasPasskey();

  expect({ asked, hasPasskey }).toStrictEqual({
    asked: { kind: 'no-passkey' },
    hasPasskey: false,
  });
});

test('it gives the presence of the passkey that tapped, and records its use', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();
  const tap = await ctx.verify(evidence);
  const passkeys = await ctx.call('devices.list-passkeys', {});

  expect({ tap, usedAtMs: passkeys.map((passkey) => passkey.lastUsedAtMs) }).toStrictEqual({
    tap: {
      kind: 'tapped',
      passkeyID: ctx.passkey.passkeyID,
      presence: {
        transport: 'http',
        evidence: { kind: 'tap', passkeyID: ctx.passkey.passkeyID, lockNumber: 0 },
      },
      settle: expect.any(Function),
    },
    usedAtMs: [ctx.clock.now()],
  });
});

test('it ties a tap to the lock it was asked under, and not to the one that stands when it comes', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();

  await ctx.call('devices.lock', {}, ctx.laptop);
  await ctx.unlock(ctx.laptop, ctx.passkey.authenticator, 1);

  const tap = await ctx.verify(evidence);

  expect(tap).toMatchObject({ presence: { evidence: { lockNumber: 0 } } });
});

test('it takes one try for each tap it asked for, passed or failed', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask(ctx.laptop, ctx.sow);
  const evidence = await ctx.passkey.authenticator.assert(asked, { isUserVerified: false });
  const failed = await ctx.verify(evidence);
  const secondEvidence = await ctx.passkey.authenticator.assert(asked);
  const second = await ctx.verify(secondEvidence);

  expect([failed, second]).toStrictEqual([
    { kind: 'refused', why: 'no-proof' },
    { kind: 'refused', why: 'unknown-challenge' },
  ]);
});

test('it takes one try for a tap whose answer lacks a part', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();

  const broken = await ctx.verify({
    response: { clientDataJSON: evidence.response.clientDataJSON },
  });

  const second = await ctx.verify(evidence);

  expect([broken, second]).toStrictEqual([
    { kind: 'refused', why: 'malformed' },
    { kind: 'refused', why: 'unknown-challenge' },
  ]);
});

test("it leaves a tap that was asked for alone at another browser's try", async () => {
  const ctx = await setupTest();
  const phone = await ctx.signIn('Phone');
  const evidence = await ctx.answer();
  const stolen = await ctx.verify(evidence, phone);
  const own = await ctx.verify(evidence);

  expect({ stolen, own: own.kind }).toStrictEqual({
    stolen: { kind: 'refused', why: 'unknown-challenge' },
    own: 'tapped',
  });
});

test.each([
  { title: 'another address', flags: { origin: 'https://nixie.example.net' } },
  { title: 'nobody verified', flags: { isUserVerified: false } },
])('it refuses a tap with $title', async (row) => {
  const ctx = await setupTest();
  const evidence = await ctx.answer(row.flags);
  const result = await ctx.verify(evidence);

  expect(result).toStrictEqual({ kind: 'refused', why: 'no-proof' });
});

test('it refuses a tap whose count did not grow, which a copy of the passkey gives', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer({ counter: 5 });
  const first = await ctx.verify(evidence);
  const secondEvidence = await ctx.answer({ counter: 5 });
  const copied = await ctx.verify(secondEvidence);

  expect({ first: first.kind, copied }).toStrictEqual({
    first: 'tapped',
    copied: { kind: 'refused', why: 'no-proof' },
  });
});

test('it refuses a tap that came 5 minutes after it was asked for', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();

  ctx.clock.advance(300_000);

  const result = await ctx.verify(evidence);

  expect(result).toStrictEqual({ kind: 'refused', why: 'lapsed' });
});

test('it refuses a tap that is no answer of a passkey', async () => {
  const ctx = await setupTest();
  const result = await ctx.verify('tap');

  expect(result).toStrictEqual({ kind: 'refused', why: 'malformed' });
});

test('it refuses a tap of another act, also while the window is open', async () => {
  const ctx = await setupTest();

  await ctx.tapAndDo();

  const other = { ...ctx.sow, inputDigest: 'digest-2' };

  const asked = await ctx.ask(ctx.laptop, other);
  const evidence = await ctx.passkey.authenticator.assert(asked);
  const result = await ctx.verify(evidence);

  expect(result).toStrictEqual({ kind: 'refused', why: 'other-purpose' });
});

test('it refuses a tap of a passkey that was removed after it was asked for', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();

  await ctx.call('devices.revoke-passkey', { passkeyID: ctx.passkey.passkeyID });

  const result = await ctx.verify(evidence);

  expect(result).toStrictEqual({ kind: 'refused', why: 'no-proof' });
});

test('it opens a window of 10 minutes once the act was done, in that browser alone', async () => {
  const ctx = await setupTest();
  const phone = await ctx.signIn('Phone');

  await ctx.tapAndDo();

  const openedAtMs = ctx.clock.now();

  const elsewhere = await ctx.readWindow(phone);

  ctx.clock.advance(600_000 - 1);

  const lastMoment = await ctx.readWindow();

  ctx.clock.advance(1);

  const after = await ctx.readWindow();

  expect({ elsewhere, lastMoment, after }).toStrictEqual({
    elsewhere: null,
    lastMoment: {
      transport: 'http',
      evidence: {
        kind: 'window',
        passkeyID: ctx.passkey.passkeyID,
        lockNumber: 0,
        untilMs: openedAtMs + 600_000,
      },
    },
    after: null,
  });
});

test('it opens a window of as many minutes as the distribution gives', async () => {
  const host = await startPasskeyHost('https://nixie.example', { passkeyWindowMinutes: 2 });
  const laptop = await host.signIn('Laptop');
  const passkey = await host.addPasskey(laptop);

  const purpose = { kind: 'act', operation: 'garden.sow', inputDigest: 'digest-1' } as const;

  const asked = await host.ask(laptop, purpose);
  const evidence = await passkey.authenticator.assert(asked);
  const tap = await host.device().taps.verify({ sessionID: laptop, purpose, evidence });

  invariant(tap.kind === 'tapped', 'the passkey answers');

  await tap.settle(true);

  host.clock.advance(120_000 - 1);

  const lastMoment = await host.device().taps.readWindow(laptop);

  host.clock.advance(1);

  const after = await host.device().taps.readWindow(laptop);

  expect({ isOpen: lastMoment !== null, after }).toStrictEqual({ isOpen: true, after: null });
});

test('it opens no window for an act that was not newly done', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();
  const tap = await ctx.verify(evidence);

  invariant(tap.kind === 'tapped', 'the passkey answers');

  await tap.settle(false);

  const result = await ctx.readWindow();

  expect(result).toBeNull();
});

test('it starts the window again at a second tap', async () => {
  const ctx = await setupTest();

  await ctx.tapAndDo();

  ctx.clock.advance(540_000);

  await ctx.tapAndDo();

  ctx.clock.advance(540_000);

  const result = await ctx.readWindow();

  expect(result).not.toBeNull();
});

test('it opens no window for a browser that was signed out while its act was done', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();
  const tap = await ctx.verify(evidence);

  invariant(tap.kind === 'tapped', 'the passkey answers');

  await ctx.call('devices.revoke', { sessionID: ctx.laptop });
  await tap.settle(true);

  const result = await ctx.readWindow();

  expect(result).toBeNull();
});

test('it ends the window with its passkey', async () => {
  const ctx = await setupTest();

  await ctx.tapAndDo();
  await ctx.call('devices.revoke-passkey', { passkeyID: ctx.passkey.passkeyID });

  const result = await ctx.readWindow();

  expect(result).toBeNull();
});

test('it ends the window with its browser and with a restart', async () => {
  const ctx = await setupTest();

  await ctx.tapAndDo();
  await ctx.call('devices.sign-out', {}, ctx.laptop);

  const signedOut = await ctx.readWindow();
  const phone = await ctx.signIn('Phone');
  const evidence = await ctx.answer({}, phone);
  const tap = await ctx.verify(evidence, phone);

  invariant(tap.kind === 'tapped', 'the passkey answers');

  await tap.settle(true);
  await ctx.restart();

  expect({ signedOut, restarted: await ctx.readWindow(phone) }).toStrictEqual({
    signedOut: null,
    restarted: null,
  });
});

test('it ends the window with an idle lock that nobody noticed, and an unlock opens none', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 1 }, ctx.laptop);
  await ctx.tapAndDo();

  const open = await ctx.readWindow();

  ctx.clock.advance(60_000);

  const locked = await ctx.readWindow();

  await ctx.unlock(ctx.laptop, ctx.passkey.authenticator, 1);

  const unlocked = await ctx.readWindow();

  expect({ wasOpen: open !== null, locked, unlocked }).toStrictEqual({
    wasOpen: true,
    locked: null,
    unlocked: null,
  });
});

test('it opens no window for the tap that set when the browser locks itself', async () => {
  const ctx = await setupTest();
  const evidence = await ctx.answer();
  const tap = await ctx.verify(evidence);

  invariant(tap.kind === 'tapped', 'the passkey answers');

  await ctx.call('devices.set-auto-lock', { afterMinutes: 10 }, ctx.laptop);
  await tap.settle(true);

  const result = await ctx.readWindow();

  expect(result).toBeNull();
});

test('it asks for the key that the passkey derives from the salt, and for none with no salt', async () => {
  const ctx = await setupTest();

  const asking = { sessionID: ctx.laptop, purpose: ctx.sow };

  const salted = await ctx.device().taps.ask({ ...asking, salt: 'c2FsdA' });
  const plain = await ctx.device().taps.ask(asking);

  invariant(salted.kind === 'asked' && plain.kind === 'asked', 'the passkey can answer');

  expect([salted.options.extensions, plain.options.extensions]).toStrictEqual([
    { prf: { eval: { first: 'c2FsdA' } } },
    undefined,
  ]);
});
