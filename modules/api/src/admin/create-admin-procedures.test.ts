import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import type { SeededPasskey } from '../test-utils/seed-passkey';
import { seedPasskey } from '../test-utils/seed-passkey';
import { seedPublishedBackupSet } from '../test-utils/seed-published-backup-set';
import { startTestAPI } from '../test-utils/start-test-api';
import type { ModelKeysPort } from '../types';
import { writeSessionRevocation } from '../utils/write-session-revocation';

type Binding = Parameters<ReturnType<typeof buildTestClient>['passkeys']['challenge']>[0]['for'];

type Gateway = NonNullable<
  Parameters<typeof startTestAPI>[1] extends infer Options
    ? Options extends { extend?: (...args: never[]) => infer Extended }
      ? Extended extends { gateway?: infer Port }
        ? Port
        : never
      : never
    : never
>;

interface SetupOptions {
  readonly gateway?: Gateway;
}

async function setupTest(options: SetupOptions = {}) {
  const origin = 'https://nixie.example.org';
  const written: [string, string][] = [];

  // what happens after the passkey check committed and before the key writes
  const hooks: { beforeWrite: (() => Promise<void>) | null } = { beforeWrite: null };

  const modelKeys: ModelKeysPort = {
    readSlots: () =>
      Promise.resolve([
        { name: 'work-key', profiles: ['chat', 'worker'], fingerprint: null, updatedAtMs: null },
      ]),
    write: async (name, value, guard) => {
      if (name !== 'work-key') {
        return { kind: 'unknown_name' };
      }

      await hooks.beforeWrite?.();

      if (guard !== undefined && !(await withWriteTransaction(api.context.log.writer, guard))) {
        return { kind: 'refused' };
      }

      written.push([name, value]);

      return { kind: 'stored', fingerprint: 'a1b2c3d4' };
    },
  };

  const api = await startTestAPI(undefined, {
    extend: () => ({
      modelKeys,
      ...(options.gateway === undefined ? {} : { gateway: options.gateway }),
    }),
  });

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);

  return {
    api,
    client,
    written,
    hooks,
    revokeDevice: () =>
      writeSessionRevocation(api.context, laptop.caller, {
        clientActionID: crypto.randomUUID(),
        sessionID: laptop.sessionID,
      }),
    registerPasskey: () => seedPasskey(api.context, { caller: laptop.caller, origin }),
    sign: async (passkey: SeededPasskey, binding: Binding) => {
      const issued = await client.passkeys.challenge({ for: binding });

      return passkey.authenticator.assert(issued.options, { origin });
    },
    readUsed: () => readRecords(api.context.log, { afterSequence: 0, kinds: ['passkey.used'] }),
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('#admin.setModelKey refuses a key with no passkey registered, and stores nothing', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({ name: 'work-key', key: 'not-a-real-key-1' }),
  );

  expect({ outcome, written: ctx.written }).toMatchObject({
    outcome: { code: 'NO_PASSKEY' },
    written: [],
  });
});

test('#admin.setModelKey refuses a key with no passkey assertion, and stores nothing', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({ name: 'work-key', key: 'not-a-real-key-1' }),
  );

  expect({ outcome, written: ctx.written }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    written: [],
  });
});

test('#admin.setModelKey refuses an assertion that another target bound, and stores nothing', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({
      name: 'work-key',
      key: 'not-a-real-key-1',
      passkey: await ctx.sign(passkey, {
        kind: 'admin',
        action: 'set_model_key',
        target: 'other-key',
      }),
    }),
  );

  expect({ outcome, written: ctx.written }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    written: [],
  });
});

test('#admin.setModelKey refuses an assertion that another action bound, and stores nothing', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({
      name: 'work-key',
      key: 'not-a-real-key-1',
      passkey: await ctx.sign(passkey, {
        kind: 'admin',
        action: 'turn_connection_off',
        target: 'work-key',
      }),
    }),
  );

  expect({ outcome, written: ctx.written }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    written: [],
  });
});

test('#admin.setModelKey stores the key and returns its fingerprint with a passkey for the name', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  const stored = await ctx.client.admin.setModelKey({
    name: 'work-key',
    key: 'not-a-real-key-1',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'set_model_key',
      target: 'work-key',
    }),
  });

  expect({ stored, written: ctx.written }).toStrictEqual({
    stored: { fingerprint: 'a1b2c3d4' },
    written: [['work-key', 'not-a-real-key-1']],
  });
});

test('#admin.setModelKey keeps the key out of the audit record of the passkey', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  await ctx.client.admin.setModelKey({
    name: 'work-key',
    key: 'not-a-real-key-1',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'set_model_key',
      target: 'work-key',
    }),
  });

  const used = await ctx.readUsed();

  expect(JSON.stringify(used)).not.toContain('not-a-real-key-1');
});

test('#admin.setModelKey refuses a name that no profile names', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({
      name: 'other-key',
      key: 'not-a-real-key-1',
      passkey: await ctx.sign(passkey, {
        kind: 'admin',
        action: 'set_model_key',
        target: 'other-key',
      }),
    }),
  );

  expect(outcome).toMatchObject({ code: 'MODEL_KEY_UNKNOWN' });
});

test('#admin.setModelKey lets the window of an earlier tap cover the check', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  await ctx.client.admin.setModelKey({
    name: 'work-key',
    key: 'not-a-real-key-1',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'set_model_key',
      target: 'work-key',
    }),
  });

  await ctx.client.admin.setModelKey({ name: 'work-key', key: 'not-a-real-key-2' });

  expect(ctx.written.map(([, value]) => value)).toStrictEqual([
    'not-a-real-key-1',
    'not-a-real-key-2',
  ]);
});

test('#admin.setModelKey refuses a key that a device revoked after the passkey check, and stores nothing', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.registerPasskey();

  const assertion = await ctx.sign(passkey, {
    kind: 'admin',
    action: 'set_model_key',
    target: 'work-key',
  });

  ctx.hooks.beforeWrite = async () => {
    await ctx.revokeDevice();
  };

  const outcome = await ctx.refusalOf(
    ctx.client.admin.setModelKey({ name: 'work-key', key: 'not-a-real-key-1', passkey: assertion }),
  );

  expect({ outcome, written: ctx.written }).toMatchObject({
    outcome: { code: 'UNAUTHORIZED' },
    written: [],
  });
});

test('#admin.readModelKeys lists each stored credential with the profiles that name it and no value', async () => {
  const ctx = await setupTest();
  const read = await ctx.client.admin.readModelKeys();

  expect(read).toStrictEqual({
    keys: [{ name: 'work-key', profiles: ['chat', 'worker'], fingerprint: null, updatedAt: null }],
  });
});

test('#admin.readHealth asks for no passkey, and reports each part that is off', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const health = await ctx.client.admin.readHealth();

  expect(health).toStrictEqual({
    gateway: { state: 'off' },
    planLogins: { state: 'off' },
    backup: { state: 'on', lastGoodAt: null },
  });
});

test('#admin.readHealth reports the last backup that reached the repository', async () => {
  const ctx = await setupTest();

  await seedPublishedBackupSet(ctx.api.writer, {
    sequence: 1,
    logHead: 12,
    receivedAt: 1_798_761_600_000,
  });

  const health = await ctx.client.admin.readHealth();

  expect(health.backup).toStrictEqual({ state: 'on', lastGoodAt: new Date(1_798_761_600_000) });
});

test('#admin.readHealth shows the gateway and each plan login with no account ID', async () => {
  const period = {
    start: '2026-12-01',
    resetsAt: '2026-12-02',
    dollars: 1,
    limit: 10,
    cap: null,
    tripped: false,
    sinceMs: null,
  };

  const ctx = await setupTest({
    gateway: {
      readStatus: () =>
        Promise.resolve({
          kind: 'ok',
          value: {
            zone: 'UTC',
            lost: false,
            providers: {},
            routes: {
              chat: { provider: 'anthropic', day: period, month: { ...period, tripped: true } },
            },
          },
        }),
      readPlanLogins: () =>
        Promise.resolve({
          kind: 'ok',
          value: { plan: { status: 'failing', accountID: 'acct-secret-1', planType: 'plus' } },
        }),
    },
  });

  const health = await ctx.client.admin.readHealth();

  expect({ health, hasAccount: JSON.stringify(health).includes('acct-secret-1') }).toStrictEqual({
    health: {
      gateway: {
        state: 'reachable',
        isLost: false,
        routes: [{ route: 'chat', provider: 'anthropic', isTripped: true }],
      },
      planLogins: {
        state: 'read',
        logins: [{ route: 'plan', status: 'failing', planType: 'plus' }],
      },
      backup: { state: 'on', lastGoodAt: null },
    },
    hasAccount: false,
  });
});

test('#admin.readHealth reports a gateway that does not answer', async () => {
  const ctx = await setupTest({
    gateway: {
      readStatus: () => Promise.resolve({ kind: 'unreachable', reason: 'no answer' }),
      readPlanLogins: () => Promise.resolve({ kind: 'unreachable', reason: 'no answer' }),
    },
  });

  const health = await ctx.client.admin.readHealth();

  expect([health.gateway, health.planLogins]).toStrictEqual([
    { state: 'unreachable' },
    { state: 'unreachable' },
  ]);
});
