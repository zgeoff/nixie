import { expect, test } from 'bun:test';
import { createPasskeyPresence } from './create-passkey-presence.ts';
import type { LivePasskey } from './create-passkey-presence.ts';
import { RECORDED_PASSKEY, RECORDED_TAPS } from './recorded-taps.ts';

function setupTest() {
  const live: LivePasskey[] = [];
  let nowMs = 1_000_000;
  let issuedCount = 0;

  const presence = createPasskeyPresence({
    clock: { now: () => nowMs },
    bytes: (count) => {
      issuedCount += 1;

      return new Uint8Array(count).fill(issuedCount);
    },
    passkeys: {
      readLive: () => Promise.resolve(live),
      writeUse: (_passkeyID, counter) => {
        live.splice(0, live.length, ...live.map((passkey) => ({ ...passkey, counter })));

        return Promise.resolve(true);
      },
    },
  });

  const asked = { sessionID: 'session-1', operation: 'shed.unlock', inputDigest: 'digest-1' };

  return {
    presence,
    asked,
    register: () => {
      live.push({ ...RECORDED_PASSKEY, counter: 0 });
    },
    advance: (byMs: number) => {
      nowMs += byMs;
    },
  };
}

test('it proves presence for the one action the passkey signed for', async () => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);

  const evidence = RECORDED_TAPS.plain;

  const proof = await ctx.presence.verify({ ...ctx.asked, evidence });

  expect(proof).toStrictEqual({ transport: 'passkey', evidence: { passkeyID: 'passkey-1' } });
});

test('it issues no challenge while the user has no passkey', async () => {
  const ctx = setupTest();

  const issued = await ctx.presence.issue(ctx.asked);

  expect(issued).toBeNull();
});

test('it takes one tap once', async () => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);

  const evidence = RECORDED_TAPS.plain;

  await ctx.presence.verify({ ...ctx.asked, evidence });

  const again = await ctx.presence.verify({ ...ctx.asked, evidence });

  expect(again).toBeNull();
});

test.each([
  ['another input', { inputDigest: 'digest-2' }],
  ['another operation', { operation: 'shed.lock' }],
  ['another session', { sessionID: 'session-2' }],
])('it refuses a tap made for %s', async (_title, changed) => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);

  const evidence = RECORDED_TAPS.plain;

  const proof = await ctx.presence.verify({ ...ctx.asked, ...changed, evidence });

  expect(proof).toBeNull();
});

test.each([
  ['from another site', RECORDED_TAPS.fromAnotherSite],
  ['with no check of who tapped', RECORDED_TAPS.withNoCheckOfTheUser],
])('it refuses a tap %s', async (_title, evidence) => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);

  const proof = await ctx.presence.verify({ ...ctx.asked, evidence });

  expect(proof).toBeNull();
});

test('it refuses a tap whose count went back, as a copied passkey gives', async () => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);
  await ctx.presence.verify({ ...ctx.asked, evidence: RECORDED_TAPS.atCountSeven });
  await ctx.presence.issue(ctx.asked);

  const proof = await ctx.presence.verify({
    ...ctx.asked,
    evidence: RECORDED_TAPS.secondAtCountThree,
  });

  expect(proof).toBeNull();
});

test('it refuses a tap that comes after its challenge lapsed', async () => {
  const ctx = setupTest();

  ctx.register();

  await ctx.presence.issue(ctx.asked);

  const evidence = RECORDED_TAPS.plain;

  ctx.advance(300_000);

  const proof = await ctx.presence.verify({ ...ctx.asked, evidence });

  expect(proof).toBeNull();
});

test('it refuses evidence that is no passkey answer', async () => {
  const ctx = setupTest();

  ctx.register();

  const proof = await ctx.presence.verify({ ...ctx.asked, evidence: 'tapped' });

  expect(proof).toBeNull();
});
