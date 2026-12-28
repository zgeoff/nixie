import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { createTestStack } from '../create-test-stack.ts';
import { readOldInstall } from './read-old-install.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import { writeOldStore } from './write-old-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-read-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeOldStore(folder);

  const started = await startUpgradeNixie({
    store,
    clock: manualClock(STORY_START_MS),
    ids: systemIDs,
    provider: buildScriptedProvider().provider,
  });

  stack.defer(started.stop);

  const session = await signInDevice(started.nixie, 'Old phone');

  return { actors: started.nixie.actors, client: started.connect(session.token) };
}

test('it reads each change that a device made, with who made it', async () => {
  const ctx = await setupTest();
  const before = await readOldInstall(ctx.client);

  await ctx.client.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
  });

  await ctx.client.act('instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'You are brisk.',
  });

  const after = await readOldInstall(ctx.client);

  expect(after).toStrictEqual({
    ...before,
    persona: { prompt: 'persona', version: 1, text: 'You are brisk.' },
    rule: expect.objectContaining({
      body: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
    }),
    origins: [
      {
        operation: 'instructions.edit',
        actorID: ctx.actors.owner.id,
        cause: [{ type: 'devices.session', id: expect.any(String) }],
        atMs: STORY_START_MS,
        result: 'done',
      },
    ],
  });
});

test('it reads the same twice, because it leaves its own reads out', async () => {
  const ctx = await setupTest();
  const first = await readOldInstall(ctx.client);
  const second = await readOldInstall(ctx.client);

  expect(second).toStrictEqual(first);
});
