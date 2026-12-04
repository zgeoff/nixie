import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { createDeviceSession } from '../test-utils/create-device-session';
import { seedPasskey } from '../test-utils/seed-passkey';
import { startTestAPI } from '../test-utils/start-test-api';
import type { RevokeGuard } from '../types';
import { createHostPasskeyProcedures } from './create-host-passkey-procedures';

interface GuardOptions {
  readonly isNeeded: boolean;
}

async function setupTest(options: GuardOptions) {
  const released: string[] = [];
  const settled: string[] = [];

  const guard: RevokeGuard = {
    probeNeeded: () => Promise.resolve(options.isNeeded),
    release: async (_tx, credentialID) => {
      released.push(credentialID);

      await Promise.resolve();

      return () => {
        settled.push(credentialID);

        return Promise.resolve();
      };
    },
  };

  const api = await startTestAPI(undefined, {
    extend: () => ({ readRevokeGuards: () => [guard] }),
  });

  const laptop = await createDeviceSession(api.context, 'laptop');
  const seeded = await seedPasskey(api.context, { caller: laptop.caller });

  return {
    seeded,
    released,
    settled,
    client: createRouterClient(createHostPasskeyProcedures(api.context)),
    readRevokedAt: async () => {
      const listed = await createRouterClient(createHostPasskeyProcedures(api.context)).list();

      return listed.find((row) => row.passkeyID === seeded.passkeyID)?.revokedAt ?? null;
    },
  };
}

test('#revoke refuses a passkey that a guard needs and revokes nothing', async () => {
  const ctx = await setupTest({ isNeeded: true });

  const refusal = await ctx.client
    .revoke({ passkeyID: ctx.seeded.passkeyID })
    .catch((error: unknown) => error);

  expect({ refusal, revokedAt: await ctx.readRevokedAt(), released: ctx.released }).toMatchObject({
    refusal: { code: 'PASSKEY_NEEDED' },
    revokedAt: null,
    released: [],
  });
});

test('#revoke lets each guard release the passkey and settles after the commit', async () => {
  const ctx = await setupTest({ isNeeded: false });

  await ctx.client.revoke({ passkeyID: ctx.seeded.passkeyID });

  expect({ released: ctx.released.length, settled: ctx.settled.length }).toStrictEqual({
    released: 1,
    settled: 1,
  });
});
