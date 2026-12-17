import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { v1Code } from '../v1-code.ts';
import { buildV1TaskCodeFiles } from './build-v1-task-code-files.ts';

function setupTest() {
  return {
    checkSource: (seeded: ReturnType<typeof buildV1TaskCodeFiles>, taskID: string) => {
      const v1 = createV1TestSource({
        records: [seeded.record],
        extraSQL: [
          'create table tasks (task_id text primary key)',
          `insert into tasks values ('${taskID}')`,
          ...seeded.sql,
        ],
      });

      onTestFinished(() => {
        v1.close();
      });

      return v1Code().check(v1.source);
    },
  };
}

test('#buildV1TaskCodeFiles builds a task tool result, its attachments and its code_files rows', () => {
  const seeded = buildV1TaskCodeFiles({
    taskID: 'gardenrun1',
    sequence: 40,
    files: [
      { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
      { fileID: 'm8q2w4z1xb', path: 'out/rows.txt', text: 'bean', mediaType: 'text/plain' },
    ],
  });

  expect(seeded).toStrictEqual({
    record: expect.objectContaining({ sequence: 40, kind: 'tool_result', thread: 'gardenrun1' }),
    content:
      '{"result":{"files":[{"file":"k3x9m2p7qa","path":"out/beds.csv","bytes":5},{"file":"m8q2w4z1xb","path":"out/rows.txt","bytes":4}]}}',
    attachments: [new TextEncoder().encode('pea,3'), new TextEncoder().encode('bean')],
    sql: [
      expect.stringContaining('create table if not exists code_files'),
      expect.stringContaining('create table if not exists code_file_sends'),
      "insert into code_files values ('k3x9m2p7qa', 'gardenrun1', 40, 0, 5, 'text/csv')",
      "insert into code_files values ('m8q2w4z1xb', 'gardenrun1', 40, 1, 4, 'text/plain')",
    ],
  });
});

test('#buildV1TaskCodeFiles seeds rows the code importer checks without a refusal', async () => {
  const ctx = setupTest();

  const seeded = buildV1TaskCodeFiles({
    taskID: 'gardenrun1',
    sequence: 40,
    files: [{ fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' }],
  });

  const refusals = await ctx.checkSource(seeded, 'gardenrun1');

  expect(refusals).toStrictEqual([]);
});
