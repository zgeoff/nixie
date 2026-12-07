import { expect, spyOn, test } from 'bun:test';
import { createHostPasskeyProcedures } from '@heynixie/api';
import {
  buildTestClient,
  createDeviceSession,
  createTestAuthenticator,
  seedPasskey,
} from '@heynixie/api/test-utils';
import type { TestAuthenticator } from '@heynixie/api/test-utils';
import { readRecords } from '@heynixie/log/records';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { createRouterClient } from '@orpc/server';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { removeKeyRows } from '../seal/remove-key-rows';
import { seedLockKey, startTestVault } from '../test-utils';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';

interface RegisterInput {
  readonly copy?: string;
  readonly clientActionID?: string;

  // the origin that the new authenticator reports
  readonly origin?: string;
}

// A vault with 3 live passkeys, and the calls that the web client makes to add one more: the tap
// that allows it, the options, the prompt that makes it, and the registration.
async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestVault();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);

  const first = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const second = await seedPasskey(api.context, { caller: laptop.caller, origin });
  const third = await seedPasskey(api.context, { caller: laptop.caller, origin });

  type Passkey = typeof first;

  const allow = async (who: Passkey) => {
    const challenge = await client.passkeys.challenge({ for: { kind: 'register' } });
    const passkey = await who.authenticator.assert(challenge.options, { origin });

    return client.passkeys.registrationOptions({ passkey });
  };

  type Issued = Awaited<ReturnType<typeof allow>>;

  return {
    api,
    client,
    origin,
    first,
    second,
    third,
    allow,

    // a registered passkey adds one key store row of its own, for its label
    labelKeys: 1,
    createLock: (who: Passkey) => seedLockKey(api.vault.context, who.authenticator.credentialID),

    // deletes the wrapped value of a passkey's copy and leaves the copy's row, as a restore of
    // older data beside a newer key store does
    removeCopyValue: async (who: Passkey) => {
      const copies = await readLiveLockCopies(api.writer.db);

      const keyIDs = copies
        .filter((stored) => stored.credential_id === who.authenticator.credentialID)
        .map((stored) => stored.key_id);

      await removeKeyRows(api.vault.context, keyIDs);
    },
    readRegisterChallenge: async () => {
      const issued = await client.passkeys.challenge({ for: { kind: 'register' } });

      return { prfSalt: issued.prfSalt, lock: issued.lock };
    },
    readHostCode: async () => {
      const issued = await createRouterClient(createHostPasskeyProcedures(api.context)).issueCode();

      return issued.code;
    },
    register: async (issued: Issued, added: TestAuthenticator, input: RegisterInput) =>
      client.passkeys.register({
        clientActionID: input.clientActionID ?? crypto.randomUUID(),
        response: await added.register(issued.options, { origin: input.origin ?? origin }),
        ...(input.copy === undefined ? {} : { copy: input.copy }),
      }),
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
    readCopyHolders: async () => {
      const rows = await sql`
        select credential_id from vault_lock_copies order by credential_id
      `.execute(api.writer.db);

      return z
        .object({ credential_id: z.string() })
        .array()
        .parse(rows.rows)
        .map((row) => row.credential_id);
    },
    countKeys: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.length;
    },
    countMarks: async () => {
      const rows = await sql`select key_id from vault_key_marks`.execute(api.writer.db);

      return rows.rows.length;
    },
    readRecordText: async () => {
      const records = await readRecords(api.context.log, { afterSequence: 0 });

      return JSON.stringify(records.map((record) => record.record.payload));
    },

    // makes the log refuse the record of each new passkey, after the key of its label is stored
    refuseRegisteredRecords: () =>
      sql`
        create trigger refuse_registered before insert on records
        when new.kind = 'passkey.registered'
        begin select raise(abort, 'the record was refused'); end
      `.execute(api.writer.db),
    acceptRegisteredRecords: () => sql`drop trigger refuse_registered`.execute(api.writer.db),

    // makes the log refuse the record that names a passkey's lock copy
    refuseCopyRecords: () =>
      sql`
        create trigger refuse_copy before insert on records
        when new.kind = 'vault.lock_copy_added'
        begin select raise(abort, 'the record was refused'); end
      `.execute(api.writer.db),
    listCopies: async () => {
      const listed = await client.passkeys.list();

      return listed.passkeys.map((passkey) => passkey.hasLockCopy);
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

test('#challenge returns the vault salt, the public key and each copy for a register check', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const issued = await ctx.readRegisterChallenge();

  expect(issued).toStrictEqual({
    prfSalt: seeded.wrapOf('any').salt,
    lock: {
      publicKey: seeded.lock.publicKey,
      copies: [
        {
          credentialID: ctx.first.authenticator.credentialID,
          wrapped: expect.stringMatching(/^[A-Za-z0-9_-]+$/u),
        },
      ],
    },
  });
});

test('#challenge returns no salt and no lock for a register check in a vault with no lock key pair, and makes no salt', async () => {
  const ctx = await setupTest();
  const issued = await ctx.readRegisterChallenge();

  expect({ issued, lock: await readVaultLock(ctx.api.writer.db) }).toStrictEqual({
    issued: { prfSalt: undefined, lock: undefined },
    lock: null,
  });
});

test('#registrationOptions returns the vault salt while the vault has a lock key pair', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const issued = await ctx.allow(ctx.first);

  expect(issued.prfSalt).toBe(seeded.wrapOf('any').salt);
});

test('#registrationOptions returns no salt while the vault has no lock key pair', async () => {
  const ctx = await setupTest();
  const issued = await ctx.allow(ctx.first);

  expect(issued.prfSalt).toBeUndefined();
});

test('#register gives a passkey that a passkey with a copy allowed a copy that opens a sealed entry', async () => {
  const ctx = await setupTest();
  const account = await ctx.addEntry();
  const seeded = await ctx.createLock(ctx.first);

  await ctx.client.vault.lock({ account });

  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  const challenge = await ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', op: 'reveal', account },
  });

  const held = challenge.lock?.copies.find((stored) => stored.credentialID === added.credentialID);
  const sealedKey = challenge.lock?.entryKey;

  invariant(held !== undefined && sealedKey !== undefined, 'the challenge has the new copy');

  const privateKey = await seeded.lock.openCopy(held.wrapped, seeded.wrapOf(added.credentialID));
  const passkey = await added.assert(challenge.options, { origin: ctx.origin });
  const entryKey = await seeded.lock.openEntryKey(sealedKey, privateKey);
  const revealed = await ctx.client.vault.reveal({ account, passkey, entryKey });

  expect(revealed).toStrictEqual({ password: 'Zk3-plain-password-77' });
});

test('#register lists the new passkey as one that holds a lock copy, and leaves no mark on its key', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({ copies: await ctx.listCopies(), marks: await ctx.countMarks() }).toStrictEqual({
    copies: [true, false, false, true],
    marks: 0,
  });
});

test('#register writes the copy into no record', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  const text = await ctx.readRecordText();

  expect(text).not.toContain(copy);
});

test('#register adds a passkey with no copy when the call brings none', async () => {
  const ctx = await setupTest();

  await ctx.createLock(ctx.first);

  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);

  await ctx.register(issued, added, {});

  const copies = await ctx.listCopies();

  expect(copies).toStrictEqual([true, false, false, false]);
});

test('#register adds a passkey with a host code without a copy, and keeps nothing of a copy that the call brings', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.client.passkeys.registrationOptions({ code: await ctx.readHostCode() });
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({ copies: [true, false, false, false], newKeys: ctx.labelKeys, marks: 0 });
});

test('#register keeps nothing of a copy when the passkey that allowed it holds no copy', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.second);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({ copies: [true, false, false, false], newKeys: ctx.labelKeys, marks: 0 });
});

test('#register keeps nothing of a copy made for a lock key pair that a revoke and a new setup replaced', async () => {
  const ctx = await setupTest();
  const old = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.third);

  await ctx.revoke(ctx.first, ctx.second);

  const next = await ctx.createLock(ctx.second);

  await next.addCopy(ctx.third.authenticator.credentialID);

  const keysBefore = await ctx.countKeys();
  const copy = await old.lock.wrapCopy(old.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({
    holders: await ctx.readCopyHolders(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({
    holders: [
      ctx.second.authenticator.credentialID,
      ctx.third.authenticator.credentialID,
    ].toSorted(),
    newKeys: ctx.labelKeys,
    marks: 0,
  });
});

test('#register keeps nothing of a copy when the registration fails its verification', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const refusal = await ctx.refusalOf(
    ctx.register(issued, added, { copy, origin: 'https://other.example.org' }),
  );

  expect({
    refusal,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toMatchObject({
    refusal: { code: 'REGISTRATION_FAILED', data: { reason: 'verification' } },
    copies: [true, false, false],
    newKeys: 0,
    marks: 0,
  });
});

test('#register keeps one copy and one key when the same registration is sent twice', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const clientActionID = crypto.randomUUID();

  const keysBefore = await ctx.countKeys();

  await ctx.register(issued, added, { copy, clientActionID });
  await ctx.register(issued, added, { copy, clientActionID });

  expect({
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({ copies: [true, false, false, true], newKeys: ctx.labelKeys + 1, marks: 0 });
});

test('#register keeps nothing of a copy that comes with options that another registration used', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const later = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);

  await ctx.register(issued, added, {});

  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(later.credentialID));
  const refusal = await ctx.refusalOf(ctx.register(issued, later, { copy }));

  expect({
    refusal,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toMatchObject({
    refusal: { code: 'REGISTRATION_FAILED', data: { reason: 'unknown_options' } },
    copies: [true, false, false, false],
    newKeys: 0,
    marks: 0,
  });
});

test('#register keeps nothing of a copy when the passkey that allowed it got its own copy after its tap', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.second);

  await seeded.addCopy(ctx.second.authenticator.credentialID);

  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({ copies: [true, true, false, false], newKeys: ctx.labelKeys, marks: 0 });
});

test('#register keeps nothing of a copy when the key store no longer holds the copy of the passkey that allowed it', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();

  await ctx.removeCopyValue(ctx.first);

  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.register(issued, added, { copy });

  expect({
    holders: await ctx.readCopyHolders(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({
    holders: [ctx.first.authenticator.credentialID],
    newKeys: ctx.labelKeys,
    marks: 0,
  });
});

test('#register writes no copy to the key store for options that lapsed', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  ctx.api.clock.advance(5 * 60 * 1000);

  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy }));

  expect({ refusal, copyWrites: copyWrites.mock.calls.length }).toMatchObject({
    refusal: { code: 'REGISTRATION_FAILED', data: { reason: 'unknown_options' } },
    copyWrites: 0,
  });
});

test('#register writes no copy to the key store for a registration that fails its verification', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  const refusal = await ctx.refusalOf(
    ctx.register(issued, added, { copy, origin: 'https://other.example.org' }),
  );

  expect({ refusal, copyWrites: copyWrites.mock.calls.length }).toMatchObject({
    refusal: { code: 'REGISTRATION_FAILED', data: { reason: 'verification' } },
    copyWrites: 0,
  });
});

test('#register adds the passkey without a copy when the key store refuses the copy', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  spyOn(ctx.api.vault.lockReader, 'writeCopyValue').mockRejectedValue(
    new Error('the key store is full'),
  );

  const registered = await ctx.register(issued, added, { copy });

  expect({
    registered,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
  }).toStrictEqual({
    registered: { passkeyID: expect.any(String) },
    copies: [true, false, false, false],
    newKeys: ctx.labelKeys,
  });
});

test('#register adds the passkey without a copy when the check before the copy is saved fails', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  spyOn(ctx.api.vault.lockReader, 'probeCopyAllowance').mockRejectedValue(
    new Error('the key store did not answer'),
  );

  const registered = await ctx.register(issued, added, { copy });

  expect({
    registered,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
  }).toStrictEqual({
    registered: { passkeyID: expect.any(String) },
    copies: [true, false, false, false],
    newKeys: ctx.labelKeys,
  });
});

test('#register adds the passkey without a copy, and keeps no key of the failed write, when the copy cannot be named', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  spyOn(ctx.api.vault.lockReader, 'writeRegistrationCopy').mockRejectedValue(
    new Error('the copy record was refused'),
  );

  const registered = await ctx.register(issued, added, { copy });

  expect({
    registered,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({
    registered: { passkeyID: expect.any(String) },
    copies: [true, false, false, false],
    newKeys: ctx.labelKeys,
    marks: 0,
  });
});

test('#register returns the first result when a registration whose copy could not be named is sent again', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const clientActionID = crypto.randomUUID();

  spyOn(ctx.api.vault.lockReader, 'writeRegistrationCopy').mockRejectedValue(
    new Error('the copy record was refused'),
  );

  const first = await ctx.register(issued, added, { copy, clientActionID });
  const second = await ctx.register(issued, added, { copy, clientActionID });

  expect(second).toStrictEqual(first);
});

test('#register refuses a second send that adds a copy to a registration sent without one', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const clientActionID = crypto.randomUUID();

  await ctx.register(issued, added, { clientActionID });

  const keysBefore = await ctx.countKeys();
  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy, clientActionID }));

  expect({
    refusal,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toMatchObject({
    refusal: { code: 'CLIENT_ACTION_ID_REUSED' },
    copies: [true, false, false, false],
    newKeys: 0,
    marks: 0,
  });
});

test('#register writes no copy to the key store for an action ID that an earlier registration used', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const earlier = await createTestAuthenticator();
  const added = await createTestAuthenticator();

  const clientActionID = crypto.randomUUID();

  const first = await ctx.allow(ctx.first);

  await ctx.register(first, earlier, { clientActionID });

  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy, clientActionID }));

  expect({ refusal, copyWrites: copyWrites.mock.calls.length }).toMatchObject({
    refusal: { code: 'CLIENT_ACTION_ID_REUSED' },
    copyWrites: 0,
  });
});

test('#register writes no copy to the key store when the same registration is sent a second time', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const clientActionID = crypto.randomUUID();

  await ctx.register(issued, added, { copy, clientActionID });

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  await ctx.register(issued, added, { copy, clientActionID });

  expect(copyWrites.mock.calls.length).toBe(0);
});

test('#register writes no copy to the key store while 10 passkeys are live', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));
  const phone = await createDeviceSession(ctx.api.context, 'phone');

  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });
  await seedPasskey(ctx.api.context, { caller: phone.caller, origin: ctx.origin });

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy }));

  expect({ refusal, copyWrites: copyWrites.mock.calls.length }).toMatchObject({
    refusal: { code: 'TOO_MANY_PASSKEYS' },
    copyWrites: 0,
  });
});

test('#register writes no copy to the key store for a credential that a live passkey already has', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const first = await ctx.allow(ctx.first);

  await ctx.register(first, added, {});

  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const copyWrites = spyOn(ctx.api.vault.lockReader, 'writeCopyValue');

  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy }));

  expect({ refusal, copyWrites: copyWrites.mock.calls.length }).toMatchObject({
    refusal: { code: 'REGISTRATION_FAILED', data: { reason: 'duplicate' } },
    copyWrites: 0,
  });
});

test('#register keeps no key and no mark of a registration whose record the log refuses', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.refuseRegisteredRecords();

  const refusal = await ctx.refusalOf(ctx.register(issued, added, { copy }));

  expect({
    refusal,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toMatchObject({
    refusal: { code: 'INTERNAL_SERVER_ERROR' },
    copies: [true, false, false],
    newKeys: 0,
    marks: 0,
  });
});

test('#register adds the passkey with its copy when a registration that the log refused is sent again', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  const clientActionID = crypto.randomUUID();

  await ctx.refuseRegisteredRecords();
  await ctx.refusalOf(ctx.register(issued, added, { copy, clientActionID }));
  await ctx.acceptRegisteredRecords();

  const registered = await ctx.register(issued, added, { copy, clientActionID });

  expect({ registered, copies: await ctx.listCopies() }).toStrictEqual({
    registered: { passkeyID: expect.any(String) },
    copies: [true, false, false, true],
  });
});

test('#register adds the passkey without a copy when the registration fails only with its copy', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.createLock(ctx.first);
  const added = await createTestAuthenticator();
  const issued = await ctx.allow(ctx.first);
  const keysBefore = await ctx.countKeys();
  const copy = await seeded.lock.wrapCopy(seeded.wrapOf(added.credentialID));

  await ctx.refuseCopyRecords();

  const registered = await ctx.register(issued, added, { copy });

  expect({
    registered,
    copies: await ctx.listCopies(),
    newKeys: (await ctx.countKeys()) - keysBefore,
    marks: await ctx.countMarks(),
  }).toStrictEqual({
    registered: { passkeyID: expect.any(String) },
    copies: [true, false, false, false],
    newKeys: ctx.labelKeys,
    marks: 0,
  });
});
