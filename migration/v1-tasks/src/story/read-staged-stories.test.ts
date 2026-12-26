import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import { buildV1Record, createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import type { V1SourceFiles } from '@heynixie/v1-import/test-utils';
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

    // Each sealed text under a key of its own, as v1 keeps them.
    seal: (sequence: number, kind: string, content: object) => ({
      record: buildV1Record({ sequence, kind, recordedAtMs: sequence * 1000 }),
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

      return { kind: outcome.kind, stories: read };
    },
  };
}

test('it reads what a started task heard and last reported, and nothing that v1 forgot', async () => {
  const ctx = setupTest();

  // The third record of the source is one whose key a forget removed.
  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSealedRecords: [
      ctx.seal(10, 'task.created', { name: 'Pond watch' }),
      ctx.seal(11, 'task.message', { body: 'Know the pond.' }),
      ctx.seal(12, 'task.message', { body: 'Is it full?' }),
      ctx.seal(13, 'task.message', { body: 'Nearly.' }),
      ctx.seal(14, 'task.message', { body: 'Full now.' }),
    ],
    extraSQL: [
      'CREATE TABLE tasks (task_id TEXT PRIMARY KEY)',
      'CREATE TABLE task_messages (from_task TEXT, to_task TEXT, kind TEXT, sent_sequence INTEGER)',
      `INSERT INTO task_messages VALUES ('conversation', 'pond-1', 'message', 11),
        ('conversation', 'pond-1', 'message', 12), ('pond-1', 'conversation', 'report', 13),
        ('pond-1', 'conversation', 'report', 14), ('tides-1', 'pond-1', 'message', 3)`,
    ],
  });

  const task = buildMockV1TaskRow({
    task_id: 'pond-1',
    created_sequence: 10,
    started_by: 'conversation',
  });

  // The forgotten message came first, so the started task has no brief left.
  const result = await ctx.readThroughImport(files, [
    task,
    { ...task, task_id: 'tides-1', started_by: null },
  ]);

  expect(result).toStrictEqual({
    kind: 'imported',
    stories: [
      [
        'pond-1',
        {
          name: 'Pond watch',
          brief: null,
          entries: [
            { atMs: 11_000, from: 'from the conversation', text: 'Know the pond.' },
            { atMs: 12_000, from: 'from the conversation', text: 'Is it full?' },
            { atMs: 14_000, from: 'your last report', text: 'Full now.' },
          ],
        },
      ],
      ['tides-1', { name: null, brief: null, entries: [] }],
    ],
  });
});
