import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER } from './constants.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { STORY_PARTS } from './story-parts.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { story: join(folder, 'story'), saved: join(folder, '0001') };
}

test('it writes only shapes that shapes.txt holds, written by bun run stores:save', async () => {
  const ctx = await setupTest();
  const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();
  const story = await writeStory(ctx.story, STORY_PARTS);

  expect(collectShapeIssues(story.lines, shapes.split('\n'))).toStrictEqual([]);
});

test("it opens the store that every feature's part wrote, and each read answers as it did", async () => {
  const ctx = await setupTest();
  const story = await writeStory(ctx.story, STORY_PARTS);

  await writeSavedStore(ctx.saved, story);

  const issues = await readSavedStoreIssues(ctx.saved);

  expect(issues).toStrictEqual([]);
});

test("it saves a read that a part adds while it writes, after the parts' own reads", async () => {
  const ctx = await setupTest();

  const story = await writeStory(ctx.story, [
    {
      feature: 'reminders',
      reads: [{ operation: 'reminders.list', input: {} }],
      write: (nixie) => {
        nixie.addRead('rules.list', { state: 'retired' });

        return Promise.resolve();
      },
    },
  ]);

  expect(story.saved.reads).toStrictEqual([
    { operation: 'reminders.list', input: {}, output: expect.anything() },
    { operation: 'rules.list', input: { state: 'retired' }, output: [] },
  ]);
});
