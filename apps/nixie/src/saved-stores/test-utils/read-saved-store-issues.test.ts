import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseStored } from '@heynixie/kernel';
import type { Feature, JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { SAVED_FILES, SAVED_STORES_FOLDER, STORY_MARK } from './constants.ts';
import { listSavedStores } from './list-saved-stores.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-saved-store-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const story = await writeStory(join(folder, 'story'), REMINDERS_STORY, new Map());

  await writeSavedStore(join(folder, '0001'), [story]);

  return {
    saved: join(folder, '0001', 'reminders'),

    // A later release's reminders, whose projection reads the payload of reminders.set through this.
    changeReader:
      (read: (payload: JsonObject) => JsonObject) =>
      (features: readonly Feature[]): readonly Feature[] =>
        features.map((feature) =>
          feature.name === 'reminders'
            ? {
                ...feature,
                projections: feature.projections.map((projection) => ({
                  ...projection,
                  version: projection.version + 1,
                  apply: (db, event) => {
                    const data = event.kind === 'reminders.set' ? read(event.data) : event.data;

                    return projection.apply(db, { ...event, data });
                  },
                })),
              }
            : feature,
        ),
  };
}

test.each(listSavedStores(SAVED_STORES_FOLDER))(
  'it finds nothing wrong with the saved store %s of the repo',
  async (name) => {
    const issues = await readSavedStoreIssues(join(SAVED_STORES_FOLDER, name));

    expect(issues).toStrictEqual([]);
  },
);

test('it finds nothing wrong with a store that the same code saved', async () => {
  const ctx = await setupTest();
  const issues = await readSavedStoreIssues(ctx.saved);

  expect(issues).toStrictEqual([]);
});

test.each(['changing features', 'collecting services'])(
  'it closes the copied store when %s throws',
  async (step) => {
    const ctx = await setupTest();

    const failure = new Error(step);

    const sqlite = await import('@heynixie/store-sqlite/test-utils');

    const open = sqlite.openInlineStore;
    let closes = 0;

    await using cleanup = new AsyncDisposableStack();

    using opening = spyOn(sqlite, 'openInlineStore');

    opening.mockImplementation(async (...args) => {
      const store = await open(...args);

      cleanup.defer(() => (closes === 0 ? store.close() : undefined));

      return {
        ...store,
        close: async () => {
          await store.close();

          closes += 1;
        },
      };
    });

    await expect(
      readSavedStoreIssues(ctx.saved, (features) => {
        if (step === 'changing features') {
          throw failure;
        }

        return features.map((feature) => ({
          ...feature,
          get name(): string {
            throw failure;
          },
        }));
      }),
    ).rejects.toBe(failure);

    expect(closes).toBe(1);
  },
);

test('it opens a saved store whose reminder holds the old field name', async () => {
  const ctx = await setupTest();

  const words = z.string().optional();

  const renamed = z
    .looseObject({ words, note: words })
    .refine((stored) => (stored.words ?? stored.note) !== undefined, { path: ['words'] });

  const issues = await readSavedStoreIssues(
    ctx.saved,
    ctx.changeReader((payload) => {
      const stored = parseStored('reminders.set', renamed, payload);

      return { ...payload, note: stored.words ?? stored.note ?? '' };
    }),
  );

  expect(issues).toStrictEqual([]);
});

test.each([
  { name: 'a renamed field read by its new name alone', field: 'words' },
  { name: 'a new required field', field: 'zone' },
])('it reports $name as a refused start that names the kind and the field', async (row) => {
  const ctx = await setupTest();

  const changed = z.looseObject({ [row.field]: z.string() });

  const issues = await readSavedStoreIssues(
    ctx.saved,
    ctx.changeReader((payload) => {
      parseStored('reminders.set', changed, payload);

      return payload;
    }),
  );

  expect(issues).toStrictEqual([
    expect.stringMatching(
      new RegExp(
        `^refused projection: reminders\\.\\w+ can't read event \\S+: reminders\\.set has no usable ${row.field}$`,
        'u',
      ),
    ),
  ]);
});

test('it reports an answer that changed', async () => {
  const ctx = await setupTest();

  const reads = join(ctx.saved, SAVED_FILES.reads);

  const text = await readFile(reads, 'utf8');

  await writeFile(reads, text.replaceAll('Order the seed potatoes', 'Order the onion sets'));

  const change =
    'is "marrowfat-9417 Order the seed potatoes marrowfat-9417", and was "marrowfat-9417 Order the onion sets marrowfat-9417"';

  const issues = await readSavedStoreIssues(ctx.saved);

  expect(issues).toStrictEqual([`reminders.list {}: the answer.reminders[0].note ${change}`]);
});

test('it reports an index in memory that stopped on the store', async () => {
  const ctx = await setupTest();

  const issues = await readSavedStoreIssues(ctx.saved, (features) =>
    features.map((feature) =>
      feature.name === 'reminders'
        ? {
            ...feature,
            inMemory: [
              {
                name: 'words',
                kinds: ['reminders.set'],
                apply: () => {
                  throw new Error('the index is full');
                },
                forget: () => {},
                clear: () => {},
              },
            ],
          }
        : feature,
    ),
  );

  expect(issues).toStrictEqual([
    'a commit hook threw: {"error":"Error"}',
    expect.stringMatching(/^words is failing: .*the index is full/u),
  ]);
});

test('it reports each line of the log that holds a text of the story', async () => {
  const ctx = await setupTest();

  const issues = await readSavedStoreIssues(ctx.saved, (features) =>
    features.map((feature) =>
      feature.name === 'reminders'
        ? {
            ...feature,
            inMemory: [
              {
                // The log names each index that stopped.
                name: STORY_MARK,
                kinds: ['reminders.set'],
                apply: () => {
                  throw new Error('the index is full');
                },
                forget: () => {},
                clear: () => {},
              },
            ],
          }
        : feature,
    ),
  );

  expect(issues).toStrictEqual([
    expect.stringMatching(
      new RegExp(
        `^the log holds a text of the story: .*kernel\\.index_stopped.*${STORY_MARK}`,
        'u',
      ),
    ),
    'a commit hook threw: {"error":"Error"}',
    expect.stringMatching(/ is failing: the index is full$/u),
  ]);
});
