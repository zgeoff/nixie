import { expect, test } from 'bun:test';
import { createHostPasskeyProcedures } from '@heynixie/api';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { readRecords, runProjectionRebuild, withWriteTransaction } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { createRouterClient } from '@orpc/server';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeVaultOffRevokeGuard } from '../lock/make-vault-off-revoke-guard';
import { readLockCopyHolders } from '../lock/read-lock-copy-holders';
import { readVaultLock } from '../lock/read-vault-lock';
import type { TestLockClient } from '../test-utils';
import { createTestLockClient, seedSealedEntry, startTestVault } from '../test-utils';

type Client = ReturnType<typeof buildTestClient>;

type LockOp = 'set_up' | 'recovery_code';

async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client: Client = buildTestClient(api.url, laptop.token, origin);

  const first = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const second = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const third = await seedPasskey(api.context, { caller: laptop.caller, origin });

  type Passkey = typeof first;

  // A challenge on the lock key pair and the passkey's tap on it. An authenticator's PRF output
  // depends on its credential and the salt, as a real one's does, and never leaves the test.
  const tap = async (who: Passkey, op: LockOp) => {
    const issued = await client.passkeys.challenge({ for: { kind: 'locked_answer', op } });
    const passkey = await who.authenticator.assert(issued.options, { origin });

    invariant(
      issued.prfSalt !== undefined && issued.lock !== undefined,
      'the challenge has a lock',
    );

    const prfOutput = new Bun.CryptoHasher('sha256')
      .update(`${passkey.id}:${issued.prfSalt}`)
      .digest()
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    return {
      passkey,
      lock: issued.lock,
      wrap: { prfOutput, salt: issued.prfSalt, credentialID: passkey.id },
    };
  };

  type Tapped = Awaited<ReturnType<typeof tap>>;

  const recoveryCode = new Uint8Array(32).fill(21);

  // what the web client sends with a tap: the first setup of a vault, and a later passkey's copy
  const sendFirst = async (lock: TestLockClient, tapped: Tapped) =>
    client.vault.setUpPasskey({
      passkey: tapped.passkey,
      copy: await lock.wrapCopy(tapped.wrap),
      publicKey: lock.publicKey,
      recoveryCopy: await lock.wrapRecoveryCopy({ code: recoveryCode, salt: tapped.wrap.salt }),
    });

  const sendCopy = async (lock: TestLockClient, tapped: Tapped) =>
    client.vault.setUpPasskey({
      passkey: tapped.passkey,
      copy: await lock.wrapCopy(tapped.wrap),
    });

  const sendRecoveryCopy = async (lock: TestLockClient, tapped: Tapped, code: number) =>
    client.vault.replaceRecoveryCode({
      passkey: tapped.passkey,
      recoveryCopy: await lock.wrapRecoveryCopy({
        code: new Uint8Array(32).fill(code),
        salt: tapped.wrap.salt,
      }),
    });

  return {
    api,
    client,
    origin,
    first,
    second,
    third,
    tap,
    recoveryCode,
    sendFirst,
    sendCopy,
    sendRecoveryCopy,
    setUpFirst: async (lock: TestLockClient, who: Passkey) => {
      const tapped = await tap(who, 'set_up');

      return sendFirst(lock, tapped);
    },
    setUpCopy: async (lock: TestLockClient, who: Passkey) => {
      const tapped = await tap(who, 'set_up');

      return sendCopy(lock, tapped);
    },
    readChallenge: async (op: LockOp) => {
      const issued = await client.passkeys.challenge({ for: { kind: 'locked_answer', op } });

      return { prfSalt: issued.prfSalt, lock: issued.lock };
    },
    readLock: () => readVaultLock(api.writer.db),
    readCopyRows: async () => {
      const rows = await sql`
        select credential_id, key_id from vault_lock_copies order by credential_id
      `.execute(api.writer.db);

      return z.object({ credential_id: z.string(), key_id: z.string() }).array().parse(rows.rows);
    },
    readKeyIDs: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.map((key) => key.key_id);
    },
    readMarkIDs: async () => {
      const rows = await sql`select key_id from vault_key_marks`.execute(api.writer.db);

      return z
        .object({ key_id: z.string() })
        .array()
        .parse(rows.rows)
        .map((row) => row.key_id);
    },
    readDestroyedCauses: async () => {
      const records = await readRecords(api.context.log, {
        afterSequence: 0,
        kinds: ['vault.keys_destroyed'],
      });

      return records.map((record) => record.record.payload['cause']);
    },
    readRecordText: async () => {
      const records = await readRecords(api.context.log, { afterSequence: 0 });

      return JSON.stringify(records.map((record) => record.record.payload));
    },
    revoke: async (target: Passkey, by: Passkey) => {
      const issued = await client.passkeys.challenge({
        for: { kind: 'revoke', passkeyID: target.passkeyID },
      });

      return client.passkeys.revoke({
        clientActionID: crypto.randomUUID(),
        passkeyID: target.passkeyID,
        passkey: await by.authenticator.assert(issued.options, { origin }),
      });
    },
    hostRevoke: (target: Passkey) =>
      createRouterClient(createHostPasskeyProcedures(api.context)).revoke({
        passkeyID: target.passkeyID,
      }),
    addEntry: async () => {
      const added = await api.vault.addEntry({
        label: 'forum login of the garden club',
        origins: ['https://forum.example.org'],
        username: 'sam@example.net',
        password: 'Zk3-plain-password-77',
        group: undefined,
        isAssistantOwned: false,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'added', 'the entry is added');

      return added.account;
    },
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('#challenge returns the vault salt and an empty lock for a setup in a vault with no lock key pair', async () => {
  const ctx = await setupTest();
  const issued = await ctx.readChallenge('set_up');

  expect(issued).toStrictEqual({
    prfSalt: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
    lock: { publicKey: null, copies: [], recoveryCopy: null },
  });
});

test('#challenge returns the same vault salt on every challenge', async () => {
  const ctx = await setupTest();
  const before = await ctx.readChallenge('set_up');
  const after = await ctx.readChallenge('recovery_code');

  expect(after.prfSalt).toBe(before.prfSalt);
});

test('#challenge refuses a setup challenge while no passkey is live, and makes no salt', async () => {
  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, 'https://nixie.example.org');

  const refusal = await client.passkeys
    .challenge({ for: { kind: 'locked_answer', op: 'set_up' } })
    .catch((error: unknown) => error);

  expect({ refusal, lock: await readVaultLock(api.writer.db) }).toMatchObject({
    refusal: { code: 'NO_PASSKEY' },
    lock: null,
  });
});

test('#setUpPasskey gives the vault a lock key pair, the passkey its copy and a recovery copy', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');

  await ctx.sendFirst(lock, tapped);

  const issued = await ctx.readChallenge('set_up');

  const copy = issued.lock?.copies[0];
  const recoveryCopy = issued.lock?.recoveryCopy;

  invariant(copy !== undefined && typeof recoveryCopy === 'string', 'the challenge has the copies');

  expect({
    publicKey: issued.lock?.publicKey,
    credentials: issued.lock?.copies.map((held) => held.credentialID),
    opened: await lock.openCopy(copy.wrapped, tapped.wrap),
    recovered: await lock.openRecoveryCopy(recoveryCopy, {
      code: ctx.recoveryCode,
      salt: tapped.wrap.salt,
    }),
  }).toStrictEqual({
    publicKey: lock.publicKey,
    credentials: [ctx.first.authenticator.credentialID],
    opened: lock.privateKey,
    recovered: lock.privateKey,
  });
});

test('#setUpPasskey returns an empty result for a first setup', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const result = await ctx.setUpFirst(lock, ctx.first);

  expect(result).toStrictEqual({});
});

test('#setUpPasskey leaves no mark on the keys it stored', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const marks = await ctx.readMarkIDs();

  expect(marks).toStrictEqual([]);
});

test('#setUpPasskey writes neither wrapped value into a record', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');
  const copy = await lock.wrapCopy(tapped.wrap);

  const recoveryCopy = await lock.wrapRecoveryCopy({
    code: ctx.recoveryCode,
    salt: tapped.wrap.salt,
  });

  await ctx.client.vault.setUpPasskey({
    passkey: tapped.passkey,
    copy,
    publicKey: lock.publicKey,
    recoveryCopy,
  });

  const text = await ctx.readRecordText();

  expect([text.includes(copy), text.includes(recoveryCopy)]).toStrictEqual([false, false]);
});

test('#setUpPasskey refuses a second lock key pair and keeps the first', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const other = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const refusal = await ctx.refusalOf(ctx.setUpFirst(other, ctx.second));
  const stored = await ctx.readLock();

  expect({ refusal, publicKey: stored?.publicKey }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    publicKey: lock.publicKey,
  });
});

test('#setUpPasskey refuses the second of 2 first setups whose challenges both returned no lock key pair', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const other = await createTestLockClient();
  const early = await ctx.tap(ctx.second, 'set_up');

  await ctx.setUpFirst(lock, ctx.first);

  const refusal = await ctx.refusalOf(ctx.sendFirst(other, early));
  const copies = await ctx.readCopyRows();

  expect({ refusal, credentials: copies.map((copy) => copy.credential_id) }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    credentials: [ctx.first.authenticator.credentialID],
  });
});

test.each([
  { title: 'a public key with no recovery copy', field: 'publicKey' as const },
  { title: 'a recovery copy with no public key', field: 'recoveryCopy' as const },
])('#setUpPasskey refuses $title and stores nothing', async (row) => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');

  const fields = {
    publicKey: lock.publicKey,
    recoveryCopy: await lock.wrapRecoveryCopy({ code: ctx.recoveryCode, salt: tapped.wrap.salt }),
  };

  const refusal = await ctx.refusalOf(
    ctx.client.vault.setUpPasskey({
      passkey: tapped.passkey,
      copy: await lock.wrapCopy(tapped.wrap),
      [row.field]: fields[row.field],
    }),
  );

  const stored = await ctx.readLock();

  expect({ refusal, publicKey: stored?.publicKey, copies: await ctx.readCopyRows() }).toMatchObject(
    { refusal: { code: 'BAD_REQUEST' }, publicKey: null, copies: [] },
  );
});

test('#setUpPasskey refuses a public key that is not an RSA key and leaves no key behind', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');
  const keysBefore = await ctx.readKeyIDs();

  const refusal = await ctx.refusalOf(
    ctx.client.vault.setUpPasskey({
      passkey: tapped.passkey,
      copy: await lock.wrapCopy(tapped.wrap),
      publicKey: 'A'.repeat(563),
      recoveryCopy: await lock.wrapRecoveryCopy({ code: ctx.recoveryCode, salt: tapped.wrap.salt }),
    }),
  );

  expect({ refusal, keys: await ctx.readKeyIDs() }).toMatchObject({
    refusal: { code: 'BAD_REQUEST' },
    keys: keysBefore,
  });
});

test('#setUpPasskey refuses a copy with no public key while the vault has no lock key pair', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const refusal = await ctx.refusalOf(ctx.setUpCopy(lock, ctx.first));

  expect({ refusal, copies: await ctx.readCopyRows() }).toMatchObject({
    refusal: { code: 'NO_LOCK_KEY' },
    copies: [],
  });
});

test('#setUpPasskey stores a second passkey its own copy of the lock key pair', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.second);

  const listed = await ctx.client.passkeys.list();

  expect(listed.passkeys.map((passkey) => passkey.hasLockCopy)).toStrictEqual([true, true, false]);
});

test('#setUpPasskey stores the copy for the passkey that answered, whatever the copy holds', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const tapped = await ctx.tap(ctx.second, 'set_up');

  await ctx.client.vault.setUpPasskey({
    passkey: tapped.passkey,
    copy: await lock.wrapCopy({
      ...tapped.wrap,
      credentialID: ctx.third.authenticator.credentialID,
    }),
  });

  const copies = await ctx.readCopyRows();

  expect(copies.map((copy) => copy.credential_id).toSorted()).toStrictEqual(
    [ctx.first.authenticator.credentialID, ctx.second.authenticator.credentialID].toSorted(),
  );
});

test('#setUpPasskey refuses to replace the only copy of the vault', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const before = await ctx.readCopyRows();
  const refusal = await ctx.refusalOf(ctx.setUpCopy(lock, ctx.first));

  expect({
    refusal,
    copies: await ctx.readCopyRows(),
    marks: await ctx.readMarkIDs(),
  }).toMatchObject({ refusal: { code: 'LAST_COPY' }, copies: before, marks: [] });
});

test('#setUpPasskey replaces a copy while another passkey holds one, and destroys the old key', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.second);

  const before = await ctx.readCopyRows();

  const old = before.find(
    (copy) => copy.credential_id === ctx.second.authenticator.credentialID,
  )?.key_id;

  await ctx.setUpCopy(lock, ctx.second);

  const after = await ctx.readCopyRows();
  const keyIDs = await ctx.readKeyIDs();

  expect({
    count: after.length,
    isReplaced: after.every((copy) => copy.key_id !== old),
    isOldKeyHeld: keyIDs.includes(old ?? ''),
    causes: await ctx.readDestroyedCauses(),
    marks: await ctx.readMarkIDs(),
  }).toStrictEqual({
    count: 2,
    isReplaced: true,
    isOldKeyHeld: false,
    causes: ['copy_replaced'],
    marks: [],
  });
});

test('#setUpPasskey refuses a copy whose challenge returned no lock key pair once the vault has one', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const early = await ctx.tap(ctx.second, 'set_up');

  await ctx.setUpFirst(lock, ctx.first);

  const refusal = await ctx.refusalOf(ctx.sendCopy(lock, early));
  const copies = await ctx.readCopyRows();

  expect({ refusal, credentials: copies.map((copy) => copy.credential_id) }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    credentials: [ctx.first.authenticator.credentialID],
  });
});

test('#setUpPasskey refuses a copy made for a lock key pair that a revoke and a new setup replaced', async () => {
  const ctx = await setupTest();
  const old = await createTestLockClient();
  const next = await createTestLockClient();

  await ctx.setUpFirst(old, ctx.first);

  const stale = await ctx.tap(ctx.third, 'set_up');

  await ctx.revoke(ctx.first, ctx.second);
  await ctx.setUpFirst(next, ctx.second);

  const refusal = await ctx.refusalOf(ctx.sendCopy(old, stale));
  const copies = await ctx.readCopyRows();
  const stored = await ctx.readLock();

  expect({
    refusal,
    credentials: copies.map((copy) => copy.credential_id),
    publicKey: stored?.publicKey,
    marks: await ctx.readMarkIDs(),
  }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    credentials: [ctx.second.authenticator.credentialID],
    publicKey: next.publicKey,
    marks: [],
  });
});

test('#setUpPasskey refuses a copy made for a lock key pair that a revoke removed', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const stale = await ctx.tap(ctx.second, 'set_up');

  await ctx.revoke(ctx.first, ctx.third);

  const refusal = await ctx.refusalOf(ctx.sendCopy(lock, stale));

  expect({ refusal, copies: await ctx.readCopyRows() }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    copies: [],
  });
});

test.each([
  { title: 'a reveal', binding: { kind: 'locked_answer', account: 'forum', op: 'reveal' } },
  { title: 'a new recovery code', binding: { kind: 'locked_answer', op: 'recovery_code' } },
  { title: 'a passkey registration', binding: { kind: 'register' } },
] as const)('#setUpPasskey refuses a tap on a challenge for $title', async (row) => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');
  const issued = await ctx.client.passkeys.challenge({ for: row.binding });

  const refusal = await ctx.refusalOf(
    ctx.client.vault.setUpPasskey({
      passkey: await ctx.first.authenticator.assert(issued.options, { origin: ctx.origin }),
      copy: await lock.wrapCopy(tapped.wrap),
      publicKey: lock.publicKey,
      recoveryCopy: await lock.wrapRecoveryCopy({ code: ctx.recoveryCode, salt: tapped.wrap.salt }),
    }),
  );

  expect({ refusal, copies: await ctx.readCopyRows() }).toMatchObject({
    refusal: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    copies: [],
  });
});

test('#setUpPasskey refuses a second call on the same tap', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const tapped = await ctx.tap(ctx.second, 'set_up');

  await ctx.sendCopy(lock, tapped);

  const refusal = await ctx.refusalOf(ctx.sendCopy(lock, tapped));

  expect(refusal).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'unknown_challenge' } });
});

test('#setUpPasskey refuses a tap from another session', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');
  const phone = await createDeviceSession(ctx.api.context, 'phone');

  const refusal = await ctx.refusalOf(
    buildTestClient(ctx.api.url, phone.token, ctx.origin).vault.setUpPasskey({
      passkey: tapped.passkey,
      copy: await lock.wrapCopy(tapped.wrap),
      publicKey: lock.publicKey,
      recoveryCopy: await lock.wrapRecoveryCopy({ code: ctx.recoveryCode, salt: tapped.wrap.salt }),
    }),
  );

  expect({ refusal, copies: await ctx.readCopyRows() }).toMatchObject({
    refusal: { code: 'PASSKEY_FAILED' },
    copies: [],
  });
});

test('#setUpPasskey stores nothing for a passkey revoked after its tap verified', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'set_up');
  const keysBefore = await ctx.readKeyIDs();

  await ctx.revoke(ctx.first, ctx.second);

  const result = await ctx.api.vault.setUpPasskey({
    credentialID: ctx.first.authenticator.credentialID,
    copy: await lock.wrapCopy(tapped.wrap),
    first: {
      publicKey: lock.publicKey,
      recoveryCopy: await lock.wrapRecoveryCopy({ code: ctx.recoveryCode, salt: tapped.wrap.salt }),
    },
    boundLockKey: null,
    guard: () => Promise.resolve(true),
  });

  expect({
    result,
    copies: await ctx.readCopyRows(),
    keys: await ctx.readKeyIDs(),
    marks: await ctx.readMarkIDs(),
  }).toStrictEqual({ result: { kind: 'refused' }, copies: [], keys: keysBefore, marks: [] });
});

test('#challenge carries the recovery copy only for a setup', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const issued = await ctx.readChallenge('recovery_code');

  expect(issued.lock).toStrictEqual({
    publicKey: lock.publicKey,
    copies: [{ credentialID: ctx.first.authenticator.credentialID, wrapped: expect.any(String) }],
  });
});

test('#replaceRecoveryCode replaces the recovery copy and destroys the old one', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const before = await ctx.readLock();
  const tapped = await ctx.tap(ctx.first, 'recovery_code');

  await ctx.sendRecoveryCopy(lock, tapped, 33);

  const issued = await ctx.readChallenge('set_up');

  const recoveryCopy = issued.lock?.recoveryCopy;

  const keyIDs = await ctx.readKeyIDs();

  invariant(typeof recoveryCopy === 'string', 'the challenge has a recovery copy');

  expect({
    recovered: await lock.openRecoveryCopy(recoveryCopy, {
      code: new Uint8Array(32).fill(33),
      salt: tapped.wrap.salt,
    }),
    isOldKeyHeld: keyIDs.includes(before?.recoveryKeyID ?? ''),
    causes: await ctx.readDestroyedCauses(),
    marks: await ctx.readMarkIDs(),
  }).toStrictEqual({
    recovered: lock.privateKey,
    isOldKeyHeld: false,
    causes: ['recovery_replaced'],
    marks: [],
  });
});

test('#replaceRecoveryCode refuses a passkey that holds no lock copy', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const before = await ctx.readLock();
  const tapped = await ctx.tap(ctx.second, 'recovery_code');
  const refusal = await ctx.refusalOf(ctx.sendRecoveryCopy(lock, tapped, 33));
  const after = await ctx.readLock();

  expect({ refusal, recoveryKeyID: after?.recoveryKeyID }).toMatchObject({
    refusal: { code: 'NO_COPY', message: 'This passkey holds no copy' },
    recoveryKeyID: before?.recoveryKeyID,
  });
});

test('#replaceRecoveryCode refuses while the vault has no lock key pair', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const tapped = await ctx.tap(ctx.first, 'recovery_code');
  const refusal = await ctx.refusalOf(ctx.sendRecoveryCopy(lock, tapped, 33));

  expect(refusal).toMatchObject({ code: 'NO_LOCK_KEY' });
});

test('#replaceRecoveryCode refuses the second of 2 replacements whose challenges returned the same recovery copy', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const one = await ctx.tap(ctx.first, 'recovery_code');
  const two = await ctx.tap(ctx.first, 'recovery_code');

  await ctx.sendRecoveryCopy(lock, one, 33);

  const afterFirst = await ctx.readLock();
  const refusal = await ctx.refusalOf(ctx.sendRecoveryCopy(lock, two, 44));
  const afterSecond = await ctx.readLock();

  expect({ refusal, recoveryKeyID: afterSecond?.recoveryKeyID }).toMatchObject({
    refusal: { code: 'LOCK_KEY_EXISTS' },
    recoveryKeyID: afterFirst?.recoveryKeyID,
  });
});

test('#replaceRecoveryCode refuses a tap on a setup challenge', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const tapped = await ctx.tap(ctx.first, 'set_up');
  const refusal = await ctx.refusalOf(ctx.sendRecoveryCopy(lock, tapped, 33));

  expect(refusal).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});

test('#revoke removes the copy of a passkey and keeps the lock key pair while another passkey holds a copy', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.second);

  const before = await ctx.readCopyRows();

  const removed = before.find(
    (copy) => copy.credential_id === ctx.second.authenticator.credentialID,
  )?.key_id;

  await ctx.revoke(ctx.second, ctx.first);

  const copies = await ctx.readCopyRows();
  const stored = await ctx.readLock();
  const keyIDs = await ctx.readKeyIDs();

  expect({
    credentials: copies.map((copy) => copy.credential_id),
    publicKey: stored?.publicKey,
    isRemovedKeyHeld: keyIDs.includes(removed ?? ''),
    causes: await ctx.readDestroyedCauses(),
    marks: await ctx.readMarkIDs(),
  }).toStrictEqual({
    credentials: [ctx.first.authenticator.credentialID],
    publicKey: lock.publicKey,
    isRemovedKeyHeld: false,
    causes: ['copy_removed'],
    marks: [],
  });
});

test('#revoke of the last copy removes the public key and the recovery copy while no entry is sealed', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const before = await ctx.readLock();
  const copiesBefore = await ctx.readCopyRows();

  await ctx.revoke(ctx.first, ctx.second);

  const stored = await ctx.readLock();
  const keyIDs = await ctx.readKeyIDs();

  const gone = [before?.recoveryKeyID ?? '', ...copiesBefore.map((copy) => copy.key_id)];

  expect({
    publicKey: stored?.publicKey,
    recoveryKeyID: stored?.recoveryKeyID,
    salt: stored?.salt,
    copies: await ctx.readCopyRows(),
    keysHeld: gone.filter((keyID) => keyIDs.includes(keyID)),
    causes: await ctx.readDestroyedCauses(),
    marks: await ctx.readMarkIDs(),
  }).toStrictEqual({
    publicKey: null,
    recoveryKeyID: null,
    salt: before?.salt,
    copies: [],
    keysHeld: [],
    causes: ['lock_key_removed'],
    marks: [],
  });
});

test('#revoke refuses the passkey with the last copy while an entry is sealed to the lock public key', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const account = await ctx.addEntry();

  await ctx.setUpFirst(lock, ctx.first);

  await seedSealedEntry(ctx.api.vault.context, account);

  const refusal = await ctx.refusalOf(ctx.revoke(ctx.first, ctx.second));
  const stored = await ctx.readLock();

  expect({ refusal, publicKey: stored?.publicKey }).toMatchObject({
    refusal: { code: 'PASSKEY_NEEDED' },
    publicKey: lock.publicKey,
  });
});

test('#revoke through the host refuses the passkey with the last copy while an entry is sealed', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const account = await ctx.addEntry();

  await ctx.setUpFirst(lock, ctx.first);

  await seedSealedEntry(ctx.api.vault.context, account);

  const refusal = await ctx.refusalOf(ctx.hostRevoke(ctx.first));
  const copies = await ctx.readCopyRows();

  expect({ refusal, credentials: copies.map((copy) => copy.credential_id) }).toMatchObject({
    refusal: { code: 'PASSKEY_NEEDED' },
    credentials: [ctx.first.authenticator.credentialID],
  });
});

test('#revoke of the last copy goes ahead once the sealed entry is forgotten', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const account = await ctx.addEntry();

  await ctx.setUpFirst(lock, ctx.first);

  await seedSealedEntry(ctx.api.vault.context, account);

  await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true), true);
  await ctx.revoke(ctx.first, ctx.second);

  const stored = await ctx.readLock();

  expect(stored?.publicKey).toBeNull();
});

test('#revoke of a passkey with a copy that is not the last goes ahead while an entry is sealed', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();
  const account = await ctx.addEntry();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.second);

  await seedSealedEntry(ctx.api.vault.context, account);

  await ctx.revoke(ctx.first, ctx.third);

  const copies = await ctx.readCopyRows();

  expect(copies.map((copy) => copy.credential_id)).toStrictEqual([
    ctx.second.authenticator.credentialID,
  ]);
});

test('it keeps a passkey that holds a lock copy live while the vault is off', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);

  const guard = makeVaultOffRevokeGuard();

  const needed = await withWriteTransaction(ctx.api.writer, (tx) =>
    Promise.all([
      guard.probeNeeded(tx, ctx.first.authenticator.credentialID),
      guard.probeNeeded(tx, ctx.second.authenticator.credentialID),
    ]),
  );

  expect(needed).toStrictEqual([true, false]);
});

test('it names the passkeys that hold a lock copy from the stored copies, with no vault service', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.third);

  const holders = await readLockCopyHolders(ctx.api.writer.db);

  expect(holders).toStrictEqual(
    new Set([ctx.first.authenticator.credentialID, ctx.third.authenticator.credentialID]),
  );
});

test('it rebuilds the lock key pair and its copies from the records', async () => {
  const ctx = await setupTest();
  const lock = await createTestLockClient();

  await ctx.setUpFirst(lock, ctx.first);
  await ctx.setUpCopy(lock, ctx.second);
  await ctx.setUpCopy(lock, ctx.second);

  const tapped = await ctx.tap(ctx.first, 'recovery_code');

  await ctx.sendRecoveryCopy(lock, tapped, 33);
  await ctx.revoke(ctx.first, ctx.second);

  const before = { lock: await ctx.readLock(), copies: await ctx.readCopyRows() };

  await runProjectionRebuild(ctx.api.context.log);

  expect({ lock: await ctx.readLock(), copies: await ctx.readCopyRows() }).toStrictEqual(before);
});
