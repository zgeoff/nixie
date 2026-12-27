import { expect, test } from 'bun:test';
import { createTestStaging } from '@heynixie/backups/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { createGrokStandIn } from '@heynixie/speech-xai/test-utils';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeStoreCopy } from '../../test-utils/write-store-copy.ts';
import { STORY_ROOT_KEY, STORY_START_MS } from './constants.ts';
import { startStoredNixie } from './start-stored-nixie.ts';
import type { ChangeFeatures } from './types.ts';

async function setupTest() {
  const folder = createTempDir('nixie-stored-start').path;

  const copy = await writeStoreCopy(folder, STORY_START_MS, STORY_ROOT_KEY);

  const clock = manualClock(STORY_START_MS);

  return {
    start: (changeFeatures: ChangeFeatures) =>
      startStoredNixie({
        dataPath: copy.dataPath,
        clock,
        purpose: 'check',
        changeFeatures,
        runtime: createFakeCodeRuntime(runFakeLines).runtime,
        codingService: createStandInService().service,
        staging: createTestStaging(),
        mailbox: createFastmailMailbox(clock.now),
        speech: createGrokStandIn(),
        log: throwHookFailure,
      }),
    openStore: async () => {
      const store = await openInlineStore(copy.dataPath, { log: throwHookFailure });

      await store.close();
    },
  };
}

test('it releases the writer lock when changing features throws', async () => {
  const ctx = await setupTest();

  const failure = new Error('changing features failed');

  await expect(
    ctx.start(() => {
      throw failure;
    }),
  ).rejects.toBe(failure);

  await expect(ctx.openStore()).resolves.toBeUndefined();
});

test('it releases the writer lock when collecting services throws', async () => {
  const ctx = await setupTest();

  const failure = new Error('reading the feature name failed');

  await expect(
    ctx.start((features) =>
      features.map((feature) => ({
        ...feature,
        get name(): string {
          throw failure;
        },
      })),
    ),
  ).rejects.toBe(failure);

  await expect(ctx.openStore()).resolves.toBeUndefined();
});

test('it releases the writer lock when two operations share a tool name', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.start((features) =>
      features.map((feature) =>
        feature.name === 'reminders'
          ? {
              ...feature,
              operations: Object.fromEntries(
                Object.entries(feature.operations).map(([name, operation]) => [
                  name,
                  { ...operation, toolName: 'reminders_list' },
                ]),
              ),
            }
          : feature,
      ),
    ),
  ).rejects.toThrow('this capability cannot be made');

  await expect(ctx.openStore()).resolves.toBeUndefined();
});
