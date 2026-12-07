import { expect, test } from 'bun:test';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { seedLockKey, seedSealedEntry, startTestVault } from '../test-utils';
import { createOpenKeys } from './create-open-keys';
import { readEntryChallenge } from './read-entry-challenge';
import { readHeldSecrets } from './read-held-secrets';

// An entry sealed to the lock public key, its entry key as the web client opens it, and the keys
// that running calls hold, on a clock the test moves.
async function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });

  const api = await startTestVault(undefined, { writerClock: clock });
  const laptop = await createDeviceSession(api.context, 'laptop');

  const passkey = await seedPasskey(api.context, {
    caller: laptop.caller,
    origin: 'https://nixie.example.org',
  });

  const added = await api.vault.addEntry({
    label: 'seed swap forum login',
    origins: ['https://seeds.example.org'],
    username: null,
    password: 'Hk4-plain-password-57',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const context = api.vault.context;

  const seeded = await seedLockKey(context, passkey.authenticator.credentialID);

  await seedSealedEntry(context, added.account);

  const issued = await readEntryChallenge(context, added.account);

  invariant(issued.lock?.entryKey !== undefined, 'the challenge has the sealed entry key');

  const raw = await seeded.lock.openEntryKey(issued.lock.entryKey, seeded.lock.privateKey);

  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.fromBase64(raw, { alphabet: 'base64url' }),
    'AES-GCM',
    false,
    ['decrypt'],
  );

  const keys = createOpenKeys(clock);

  const row = await readEntryByAccount(api.writer.db, added.account);

  invariant(row !== undefined, 'the entry has a row');

  return {
    clock,
    keys,
    key,
    entryID: row.entry_id,
    readHeld: () => readHeldSecrets(context, keys),
  };
}

test('it opens the secret of an entry whose key a running call holds before the deadline', async () => {
  const ctx = await setupTest();

  const holders = await ctx.keys.hold(
    { entryID: ctx.entryID, key: ctx.key, expiresAtMs: 1_120_000 },
    () => {
      const reading = ctx.readHeld();

      ctx.clock.advance(119_999);

      return reading;
    },
  );

  expect(holders).toStrictEqual([
    {
      secret: 'Hk4-plain-password-57',
      isCardCode: false,
      origins: ['https://seeds.example.org'],
    },
  ]);
});

test('it opens no secret with a key whose deadline passes while the read of the entry is under way', async () => {
  const ctx = await setupTest();

  const holders = await ctx.keys.hold(
    { entryID: ctx.entryID, key: ctx.key, expiresAtMs: 1_120_000 },
    () => {
      const reading = ctx.readHeld();

      ctx.clock.advance(120_000);

      return reading;
    },
  );

  expect(holders).toStrictEqual([]);
});
