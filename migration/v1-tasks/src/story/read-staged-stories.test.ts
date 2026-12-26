import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import { buildV1Record, createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import type { V1SourceFiles } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildMockV1TaskRow } from '../test-utils/build-mock-v1-task-row';
import type { TaskStory, V1TaskRow } from '../types';
import { readStagedStories } from './read-staged-stories';

// A temp folder for a v1 source, and an import whose one importer reads the stories of the given tasks
// from the history that the import wrote.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-task-stories-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const targetDir = join(folder, 'v2');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    folder,

    // Each sealed text on the task's thread, under a key of its own, as v1 keeps them.
    seal: (sequence: number, kind: string, content: object, payload: object = {}) => ({
      record: buildV1Record({
        sequence,
        kind,
        thread: 'c55pondpnd',
        payload: JSON.stringify(payload),
      }),
      keyID: `00000000-0000-4000-8000-0000000000${String(sequence)}`,
      content: JSON.stringify(content),
    }),
    readThroughImport: async (files: V1SourceFiles, tasks: readonly V1TaskRow[]) => {
      const read: (readonly [string, TaskStory])[] = [];

      const probe: FeatureImporter = {
        name: 'tasks',
        tables: ['tasks', 'task_messages'],
        check: () => Promise.resolve([]),
        run: async (source, target) => {
          read.push(...(await readStagedStories(source, target, tasks)));

          return {
            counts: {},
            accounted: {
              tasks: { kind: 'derived', reason: 'the test only reads the stories' },
              task_messages: { kind: 'derived', reason: 'the test only reads the stories' },
            },
            excluded: [],
          };
        },
        verify: () => Promise.resolve([]),
      };

      const outcome = await runImport(
        { ...files, targetPath: join(targetDir, 'nixie.db'), targetKeyFile },
        [probe],
        createTestTarget(),
      );

      invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

      return { kind: outcome.kind, stories: read };
    },
  };
}

test('it reads the brief a started task was given, what it heard after, and its last report', async () => {
  const ctx = setupTest();

  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSealedRecords: [
      ctx.seal(10, 'task.created', { name: 'Pond watch' }, { briefMessageID: 'm-brief' }),
      ctx.seal(11, 'task_message', { body: 'Know the pond.' }),
      ctx.seal(12, 'owner_message', { text: 'Mind the heron.' }),
      ctx.seal(13, 'task.run_ended', { body: 'Nearly full.' }, { cause: 'reported' }),
      ctx.seal(14, 'task_message', { body: 'Is it full?' }),
      ctx.seal(15, 'task.run_ended', { body: 'Full now.' }, { cause: 'no_report' }),
      ctx.seal(16, 'task.run_ended', { body: 'Nothing to do.' }, { cause: 'no_work' }),
    ],
    extraSQL: [
      'CREATE TABLE tasks (task_id TEXT PRIMARY KEY)',
      'CREATE TABLE task_messages (message_id TEXT, from_task TEXT, to_task TEXT, sent_sequence INTEGER)',
      `INSERT INTO task_messages VALUES ('m-brief', 'conversation', 'c55pondpnd', 11),
        ('m-later', 'tides-1', 'c55pondpnd', 14)`,
    ],
  });

  const result = await ctx.readThroughImport(files, [
    buildMockV1TaskRow({ task_id: 'c55pondpnd', created_sequence: 10, started_by: 'conversation' }),
  ]);

  expect(result).toStrictEqual({
    kind: 'imported',
    stories: [
      [
        'c55pondpnd',
        {
          name: 'Pond watch',
          brief: 'Know the pond.',
          entries: [
            { atMs: 12_000, from: 'from your human', text: 'Mind the heron.' },
            { atMs: 14_000, from: 'from the task tides-1', text: 'Is it full?' },
            { atMs: 15_000, from: 'your last report', text: 'Full now.' },
          ],
        },
      ],
    ],
  });
});

test('it takes no later message for a brief that v1 forgot', async () => {
  const ctx = setupTest();

  // The third record of the source is one whose key a forget removed.
  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSealedRecords: [
      ctx.seal(10, 'task.created', { name: 'Pond watch' }, { briefMessageID: 'm-brief' }),
      ctx.seal(11, 'task_message', { body: 'Is it full?' }),
    ],
    extraSQL: [
      'CREATE TABLE tasks (task_id TEXT PRIMARY KEY)',
      'CREATE TABLE task_messages (message_id TEXT, from_task TEXT, to_task TEXT, sent_sequence INTEGER)',
      `INSERT INTO task_messages VALUES ('m-brief', 'conversation', 'c55pondpnd', 3),
        ('m-later', 'conversation', 'c55pondpnd', 11)`,
    ],
  });

  const result = await ctx.readThroughImport(files, [
    buildMockV1TaskRow({ task_id: 'c55pondpnd', created_sequence: 10, started_by: 'conversation' }),
  ]);

  expect(result.stories).toStrictEqual([
    [
      'c55pondpnd',
      {
        name: 'Pond watch',
        brief: null,
        entries: [{ atMs: 11_000, from: 'from the conversation', text: 'Is it full?' }],
      },
    ],
  ]);
});

test('it reads the brief of an older task from its creation', async () => {
  const ctx = setupTest();

  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSealedRecords: [
      ctx.seal(10, 'task.created', { name: 'Pond watch', brief: 'Know the pond.' }),
    ],
    extraSQL: [
      'CREATE TABLE tasks (task_id TEXT PRIMARY KEY)',
      'CREATE TABLE task_messages (message_id TEXT, from_task TEXT, to_task TEXT, sent_sequence INTEGER)',
    ],
  });

  const result = await ctx.readThroughImport(files, [
    buildMockV1TaskRow({ task_id: 'c55pondpnd', created_sequence: 10, started_by: 'conversation' }),
  ]);

  expect(result.stories).toStrictEqual([
    ['c55pondpnd', { name: 'Pond watch', brief: 'Know the pond.', entries: [] }],
  ]);
});
