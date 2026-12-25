import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { z } from 'zod';
import { collectDataKeys } from './collect-data-keys.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER, STORY_MARK, STORY_START_MS } from './constants.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { STORY_PARTS } from './story-parts.ts';
import type { StoryPart } from './types.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { story: join(folder, 'story'), saved: join(folder, '0001') };
}

// One test for every check, because running a part takes most of the time that a test has.
test.each(STORY_PARTS.map((part) => [part.name ?? part.feature, part] as const))(
  'it writes only shapes that shapes.txt holds for %s, opens that store with the same answers, and logs no text of it',
  async (_name, part) => {
    const ctx = await setupTest();
    const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();
    const story = await writeStory(ctx.story, part, collectDataKeys(STORY_PARTS));

    await writeSavedStore(ctx.saved, [story]);

    const issues = await readSavedStoreIssues(join(ctx.saved, story.name));

    expect({
      shapes: collectShapeIssues(story.lines, shapes.split('\n')),
      store: issues,
      leaked: story.logged.filter((line) => line.includes(STORY_MARK)),
    }).toStrictEqual({ shapes: [], store: [], leaked: [] });
  },
);

test("it acts a read that a part added with an ID the store gave, after the part's own reads", async () => {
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
    reads: [{ operation: 'reminders.list', input: {} }],
  };

  const story = await writeStory(ctx.story, part, new Map());

  expect(story.saved.reads).toStrictEqual([
    { operation: 'reminders.list', input: {}, output: { reminders: [], next: null } },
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
          title: `${STORY_MARK} Seed swap ${STORY_MARK}`,
          body: `${STORY_MARK} Bring peas. ${STORY_MARK}`,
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

test('it restores a backup as often as a part asks', async () => {
  const ctx = await setupTest();

  const story = await writeStory(
    ctx.story,
    {
      ...REMINDERS_STORY,
      write: async (nixie) => {
        await nixie.restoreBackup();
        await nixie.restoreBackup();
      },
      reads: [{ operation: 'kernel.status', input: {} }],
    },
    new Map(),
  );

  const events = readTableRows(story.dataPath, 'events_log');

  expect(events.filter((event) => event['kind'] === 'kernel.restored')).toBeArrayOfSize(2);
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
