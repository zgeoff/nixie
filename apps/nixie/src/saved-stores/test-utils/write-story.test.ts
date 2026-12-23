import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER } from './constants.ts';
import { STORY_PARTS } from './story-parts.ts';
import { writeStory } from './write-story.ts';

test('it writes only shapes that shapes.txt holds, written by bun run stores:save', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();
  const story = await writeStory(folder, STORY_PARTS);

  expect(collectShapeIssues(story.lines, shapes.split('\n'))).toStrictEqual([]);
});
