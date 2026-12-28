import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { createTestStack } from '../create-test-stack.ts';
import { buildDroppedLineFeature } from './build-dropped-line-feature.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import { writeOldStore } from './write-old-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-dropped-line-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeOldStore(folder);

  const clock = manualClock(STORY_START_MS);

  return {
    clock,

    // Starts nixie on the store with a letterbox of its own, until the test ends or stops it.
    start: async () => {
      const line = buildDroppedLineFeature();

      const started = await startUpgradeNixie({
        store,
        clock,
        ids: systemIDs,
        provider: buildScriptedProvider().provider,
        add: () => ({ features: [line.feature], rows: { 'letterbox.post': ['you'] } }),
      });

      stack.defer(started.stop);

      return { ...started, left: line.left };
    },
  };
}

test('it never posts again a letter that may have gone, and keeps asking you about it after a restart', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();
  const session = await signInDevice(first.nixie, 'Old phone');

  await first.nixie.you.actByName('letterbox.post', { to: 'shed' });

  const asked = await waitFor(async () => {
    const questions = await first.connect(session.token).act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);
    invariant(questions.value.length === 1, `${questions.value.length} cards are open`);

    return questions.value;
  });

  await first.stop();

  const second = await ctx.start();

  // Past any retry's time.
  ctx.clock.advance(24 * 60 * 60 * 1000);

  await waitForQuiet();

  const after = await second.connect(session.token).act('kernel.questions', { state: 'open' });

  expect({
    why: asked.map((question) => question.reason.kind),
    after,
    left: [first.left, second.left],
  }).toStrictEqual({
    why: ['unknown-send'],
    after: expect.objectContaining({ value: asked }),
    left: [['shed'], []],
  });
});
