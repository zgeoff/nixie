import { expect, test } from 'bun:test';
import { isWakingRecord, readInbox } from '@heynixie/tasks/inbox';
import { createConversationTask } from '@heynixie/tasks/task';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';
import { defaultAPISettings } from '../utils/default-api-settings';

async function setupTest() {
  const api = await startTestAPI({ ...defaultAPISettings, agentName: 'Aster' });
  const first = await createDeviceSession(api.context, 'desk');
  const other = await createDeviceSession(api.context, 'tablet');

  return {
    ...api,
    first: buildTestClient(api.url, first.token).surroundings,
    other: buildTestClient(api.url, other.token).surroundings,
    readChanges: () => readInbox(api.context, 'conversation'),
  };
}

test('#surroundings.read starts off with the configured assistant name', async () => {
  const ctx = await setupTest();
  const choice = await ctx.first.read();

  expect(choice).toStrictEqual({
    hasCompany: false,
    version: 0,
    agentName: 'Aster',
  });
});

test('#surroundings.read shows the change made on another client', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.first.set({ hasCompany: true, version: 0 });

  const choice = await ctx.other.read();

  expect(choice).toStrictEqual({
    hasCompany: true,
    version: 1,
    agentName: 'Aster',
  });
});

test('#surroundings.set wakes the conversation once per change despite simultaneous retries', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await Promise.all([
    ctx.first.set({ hasCompany: true, version: 0 }),
    ctx.other.set({ hasCompany: true, version: 0 }),
  ]);

  const result = await ctx.other.set({ hasCompany: false, version: 1 });

  expect(result).toStrictEqual({ hasCompany: false, version: 2 });

  const changes = await ctx.readChanges();

  expect(changes.map((record) => [record.payload, isWakingRecord(record)])).toStrictEqual([
    [{ hasCompany: true, version: 1 }, true],
    [{ hasCompany: false, version: 2 }, true],
  ]);
});

test('#surroundings.set returns the current choice on a stale conflicting edit without waking again', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.first.set({ hasCompany: true, version: 0 });
  await ctx.first.set({ hasCompany: false, version: 1 });

  const result = await ctx.other.set({ hasCompany: true, version: 0 });

  expect(result).toStrictEqual({ hasCompany: false, version: 2 });

  const changes = await ctx.readChanges();

  expect(changes).toHaveLength(2);
});

test('#surroundings.set refuses an unsigned caller', async () => {
  const ctx = await setupTest();

  const change = buildTestClient(ctx.url).surroundings.set({ hasCompany: true, version: 0 });

  await Promise.allSettled([change]);

  await expect(change).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
