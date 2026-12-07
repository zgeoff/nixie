import { expect, test } from 'bun:test';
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
import { seedLockKey, startTestVault } from '../test-utils';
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
