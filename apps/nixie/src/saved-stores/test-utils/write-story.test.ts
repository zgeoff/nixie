import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER, STORY_START_MS } from './constants.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { STORY_PARTS } from './story-parts.ts';
import type { StoryPart } from './types.ts';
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

test('it acts a read that a part added with an ID the store gave', async () => {
  const ctx = await setupTest();

  const part: StoryPart = {
    feature: 'notebook',
    write: async (nixie) => {
      const written = await nixie.act('notebook.write', {
        title: 'Seed swap',
        body: 'Bring peas.',
      });

      nixie.addRead({
        operation: 'notebook.read',
        input: { noteID: z.object({ noteID: z.string() }).parse(written).noteID },
      });
    },
    reads: [],
  };

  const story = await writeStory(ctx.story, [part]);

  expect(story.saved.reads).toStrictEqual([
    {
      operation: 'notebook.read',
      input: { noteID: expect.any(String) },
      output: {
        kind: 'found',
        note: {
          noteID: expect.any(String),
          shortID: expect.any(String),
          version: 1,
          state: 'active',
          title: 'Seed swap',
          body: 'Bring peas.',
          tags: [],
          isPrivate: false,
          createdAtMs: STORY_START_MS,
          editedAtMs: STORY_START_MS,
          retiredAtMs: null,
          links: [],
          linkedFrom: [],
        },
      },
    },
  ]);
});

test("it opens the store that every feature's part wrote, and each read answers as it did", async () => {
  const ctx = await setupTest();
  const story = await writeStory(ctx.story, STORY_PARTS);

  await writeSavedStore(ctx.saved, story);

  const issues = await readSavedStoreIssues(ctx.saved);

  expect(issues).toStrictEqual([]);
});
