import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import { createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import { v1Tasks } from '@heynixie/v1-tasks';
import {
  buildMockV1TaskSource,
  buildMockV1TaskTriggerRow,
  buildMockV1VersionRow,
  buildV1TaskContents,
} from '@heynixie/v1-tasks/test-utils';
import type { V1TaskSource } from '@heynixie/v1-tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildV1ReminderContents } from '../test-utils/build-v1-reminder-contents.ts';
import { buildV1ReminderSource } from '../test-utils/build-v1-reminder-source.ts';
import type { V1ReminderSource } from '../types.ts';
import { v1Reminders } from '../v1-reminders.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-triggers-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const handedTasks: ReadonlyMap<string, string>[] = [];
  const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  return {
    importAll: async (reminderData: V1ReminderSource, taskData: V1TaskSource) => {
      const contents = buildV1ReminderContents(reminderData);
      const taskContents = buildV1TaskContents(taskData);

      const files = await createV1Source(folder, {
        deploymentKeyText: keyText,
        withErasure: true,
        extraRecords: contents.records,
        extraSQL: [...contents.extraSQL, ...taskContents.extraSQL],
      });

      const targetDir = join(folder, 'v2');
      const keyFile = join(folder, 'import.key');
      const targetKeyFile = join(folder, 'root.key');

      mkdirSync(targetDir);
      writeFileSync(keyFile, keyText, { mode: 0o600 });
      writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

      return runImport(
        {
          sourceDir: files.sourceDir,
          keyFile,
          fingerprintFile: files.fingerprintFile,
          targetPath: join(targetDir, 'nixie.db'),
          targetKeyFile,
        },
        [
          v1Reminders({ ownerZone: 'UTC', readNowMs: () => 0, carryAfterMs: () => {} }),
          v1Tasks({
            taskTools: [],
            ownerZone: 'UTC',
            toolRenames: {},
            onTasks: (taskIDs) => {
              handedTasks.push(taskIDs);
            },
            carryTask: () => {},
            readAccountIDs: () => new Set(),
            readNowMs: () => 0,
            v1ConfigFile: null,
          }),
        ],
        createTestTarget({ answer: () => ({ kind: 'asked', questionShortID: 'q1' }) }),
      );
    },
  };
}

test('it imports one v1 source with active, stopped and spent reminders and task schedules, and accounts for each shared trigger row once', async () => {
  const ctx = setupTest();
  const setAtMs = Date.parse('2026-12-16T00:00:00.000Z');
  const newYearAtMs = Date.parse('2026-01-01T00:00:00.000Z');

  const reminderData = buildV1ReminderSource(
    [
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'ra1',
        name: 'Water the ferns',
        note: '',
        at: '2031-01-02T09:00:00.000Z',
        setAtMs,
        after: 'nothing',
      },
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'ra2',
        name: 'Book the hall',
        note: '',
        at: '2031-01-03T09:00:00.000Z',
        setAtMs,
        after: 'cancelled',
      },
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000003',
        shortID: 'ra3',
        name: 'Stretch',
        note: '',
        at: '2026-12-16T06:00:00.000Z',
        setAtMs,
        after: 'fired',
        firedAt: '2026-12-16T06:00:04.000Z',
      },
    ],
    {},
    5,
  );

  const taskData = buildMockV1TaskSource({
    versions: [
      buildMockV1VersionRow(),
      buildMockV1VersionRow({ definition_hash: 'h3', definition_id: 'new-year-note' }),
    ],
    triggers: [
      buildMockV1TaskTriggerRow(),
      buildMockV1TaskTriggerRow({ definition_id: 'old-digest', definition_hash: null }),
      buildMockV1TaskTriggerRow({
        definition_id: 'new-year-note',
        definition_hash: 'h3',
        trigger: '{"at":"2026-01-01T00:00:00.000Z"}',
        after: newYearAtMs,
      }),
    ],
    keyDefinitionIDs: ['old-digest', 'new-year-note'],
  });

  const outcome = await ctx.importAll(reminderData, taskData);

  invariant(outcome.kind === 'imported', () => `the import refused: ${JSON.stringify(outcome)}`);

  const shared = outcome.manifest.accounts.filter(
    (entry) => entry.table === 'trigger_definitions' || entry.table === 'trigger_keys',
  );

  expect(shared).toStrictEqual([
    {
      importer: 'reminders',
      table: 'trigger_definitions',
      account: { kind: 'rows', imported: 0, skipped: 3, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'reminders',
      table: 'trigger_keys',
      account: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'tasks',
      table: 'trigger_definitions',
      account: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'tasks',
      table: 'trigger_keys',
      account: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'tasks',
      table: 'trigger_definitions',
      account: { kind: 'rows', imported: 0, skipped: 0, pending: 1, unrepresentable: 0 },
    },
  ]);
});
