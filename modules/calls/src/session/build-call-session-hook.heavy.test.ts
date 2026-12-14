import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { startTestCallsAPI } from '../test-utils/start-test-calls-api';
import { readCall } from '../utils/read-call';

async function setupTest() {
  const api = await startTestCallsAPI({});
  const session = await createDeviceSession(api.context, 'Study');
  const key = await seedPasskey(api.context, { caller: session.caller });

  const client = buildTestClient(api.url, session.token, key.origin);

  return { ...api, client, key };
}

test('it ends the call in the session that the user locks manually', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.connect({ callID: started.callID });
  await ctx.client.sessions.lock({});

  const call = await readCall(ctx.writer.db, started.callID);

  expect(call?.endedBy).toBe('you');
});

test('it keeps a connected call through idle lock and allows only hang-up on that call', async () => {
  const ctx = await setupTest();

  const request = { generation: 0, idleMs: 60_000 };

  const options = await ctx.client.sessions.lockChallenge(request);
  const assertion = await ctx.key.authenticator.assert(options, { origin: ctx.key.origin });

  await ctx.client.sessions.configureLock({ ...request, assertion });

  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  const callID = started.callID;

  await ctx.client.calls.connect({ callID });

  ctx.clock.advance(60_000);

  const call = await readCall(ctx.writer.db, callID);

  expect(call?.state).toBe('live');

  const refused = [
    ctx.client.calls.get({ callID }),
    ctx.client.calls.connect({ callID }),
    ctx.client.calls.hangUp({ callID: 'other', clientActionID: crypto.randomUUID() }),
  ];

  const outcomes = await Promise.allSettled(refused);

  expect(outcomes).toStrictEqual(
    Array.from({ length: 3 }, () => ({
      status: 'rejected',
      reason: expect.objectContaining({ code: 'UNAUTHORIZED' }),
    })),
  );

  const ended = await ctx.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });

  expect(ended).toStrictEqual({ callID, state: 'ended', endedBy: 'you' });
});
