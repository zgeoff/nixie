import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KERNEL_STORY } from './kernel-story.ts';
import { SECRETS_STORY } from './secrets-story.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-parts-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it saves a read of what an action returned, which fails once nixie cannot read it', async () => {
  const ctx = await setupTest();
  const story = await writeStory(join(ctx.folder, 'story'), KERNEL_STORY, new Map());

  const result = expect.objectContaining({ kind: 'done' });

  expect(story.saved.reads).toContainEqual({
    operation: 'kernel.result',
    input: { actionID: expect.any(String) },
    output: expect.objectContaining({ result }),
  });
});

test('it saves a list that says a secret is short, which it no longer says once nixie cannot read the value', async () => {
  const ctx = await setupTest();
  const story = await writeStory(join(ctx.folder, 'story'), SECRETS_STORY, new Map());

  const short = expect.objectContaining({ isTooShortToScrub: true });

  expect(story.saved.reads).toContainEqual({
    operation: 'shed.list',
    input: {},
    output: expect.objectContaining({ kept: expect.arrayContaining([short]) }),
  });
});
