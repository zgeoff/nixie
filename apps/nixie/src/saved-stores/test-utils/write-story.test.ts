import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectDataKeys } from './collect-data-keys.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER, STORY_MARK } from './constants.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { STORY_PARTS } from './story-parts.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { story: join(folder, 'story'), saved: join(folder, '0001') };
}

// One test for every check, because running a part takes most of the time that a test has.
test.each(STORY_PARTS)(
  'it writes only shapes that shapes.txt holds for $feature, opens that store with the same answers, and logs no text of it',
  async (part) => {
    const ctx = await setupTest();
    const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();
    const story = await writeStory(ctx.story, part, collectDataKeys(STORY_PARTS));

    await writeSavedStore(ctx.saved, [story]);

    const issues = await readSavedStoreIssues(join(ctx.saved, part.feature));

    expect({
      shapes: collectShapeIssues(story.lines, shapes.split('\n')),
      store: issues,
      leaked: story.logged.filter((line) => line.includes(STORY_MARK)),
    }).toStrictEqual({ shapes: [], store: [], leaked: [] });
  },
);

test('it fails when a part restarts nixie before the model gave an answer it queued', async () => {
  const ctx = await setupTest();

  const written = writeStory(
    ctx.story,
    {
      ...REMINDERS_STORY,
      write: async (nixie) => {
        nixie.queueAnswers({ text: 'Sow the kale in May.' });

        await nixie.restart();
      },
    },
    new Map(),
  );

  await expect(written).rejects.toThrow(
    'the reminders part went wrong: the model was asked 0 times and had 1 answers, of which 1 are left',
  );
});

test('it fails when a part queues an answer that the model is never asked for', async () => {
  const ctx = await setupTest();

  const written = writeStory(
    ctx.story,
    {
      ...REMINDERS_STORY,
      write: (nixie) => {
        nixie.queueAnswers({ text: 'Sow the kale in May.' });

        return Promise.resolve();
      },
    },
    new Map(),
  );

  await expect(written).rejects.toThrow(
    'the reminders part went wrong: the model was asked 0 times and had 1 answers, of which 1 are left',
  );
});
