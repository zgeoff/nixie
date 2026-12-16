import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createV1Source } from '@heynixie/v1-import/test-utils';

interface V1Schedule {
  readonly id: string;
  readonly tools: readonly string[];
}

// A stopped v1 source with every table the importers read, empty but for the given v1 task
// schedules, each armed daily at 07:30 in the owner's zone with its v1 tools, beside a fresh v2
// root key. The import runs as its own process, as an operator runs it.
async function setupTest(schedules: readonly V1Schedule[]) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const tables = [
    'CREATE TABLE tasks (task_id TEXT PRIMARY KEY, is_conversation INTEGER, state TEXT, definition_id TEXT, created_sequence INTEGER, read_cursor INTEGER)',
    'CREATE TABLE task_runs (run_id INTEGER PRIMARY KEY, task_id TEXT, ended_sequence INTEGER)',
    'CREATE TABLE task_messages (message_id INTEGER PRIMARY KEY, to_task TEXT, sent_sequence INTEGER)',
    'CREATE TABLE task_waits (wait_id INTEGER PRIMARY KEY, task_id TEXT, wait_state TEXT)',
    'CREATE TABLE timers (timer_id INTEGER PRIMARY KEY, task_id TEXT, fired_sequence INTEGER, withdrawn_sequence INTEGER)',
    'CREATE TABLE task_definition_versions (definition_hash TEXT PRIMARY KEY, definition_id TEXT, form TEXT, files TEXT)',
    'CREATE TABLE trigger_definitions (definition_id TEXT PRIMARY KEY, source_id TEXT, definition_hash TEXT, target TEXT, trigger TEXT, after INTEGER, hold_slot INTEGER, hold_until INTEGER)',
    'CREATE TABLE trigger_keys (source_key TEXT PRIMARY KEY, sequence INTEGER)',
    'CREATE TABLE trigger_sources (source_id TEXT PRIMARY KEY)',
    'CREATE TABLE reminders (reminder_id TEXT PRIMARY KEY, short_id TEXT, reminder_hash TEXT, trigger TEXT, state TEXT, origin TEXT, set_sequence INTEGER, fired_at INTEGER, updated_sequence INTEGER)',
    'CREATE TABLE reminder_versions (reminder_hash TEXT PRIMARY KEY, name TEXT, note TEXT, trigger TEXT)',
    'CREATE TABLE reminder_moves (definition_id TEXT PRIMARY KEY)',
    'CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER, text_seq INTEGER, is_private INTEGER, read_at INTEGER, owner_opened_at INTEGER, retired_at INTEGER, retire_at INTEGER, created_at INTEGER)',
    'CREATE TABLE notebook_versions (note_id TEXT, version INTEGER, seq INTEGER)',
    'CREATE TABLE notebook_links (link_key TEXT PRIMARY KEY, from_note_id TEXT, from_item INTEGER, target_kind TEXT, target_id TEXT, type TEXT, reason_seq INTEGER, created_at INTEGER)',
    'CREATE TABLE memory_items (item_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER, is_pinned INTEGER, subject TEXT, until INTEGER, created_sequence INTEGER)',
    'CREATE TABLE memory_versions (item_id TEXT, version INTEGER, change TEXT, state TEXT, sealed TEXT, evidence TEXT, intent_evidence TEXT, origin TEXT, source TEXT, sequence INTEGER, recorded_at INTEGER, until INTEGER, sources TEXT)',
    'CREATE TABLE memory_labels (item_id TEXT, revision INTEGER, version INTEGER, sealed TEXT, sequence INTEGER, recorded_at INTEGER)',
    'CREATE TABLE memory_item_keys (key_id TEXT PRIMARY KEY, item_id TEXT, kind TEXT, version INTEGER, sealed_evidence_quote TEXT, sealed_intent_quote TEXT, from_sequence INTEGER, removed_sequence INTEGER)',
    'CREATE TABLE memory_evidence_purges (item_id TEXT, purged_sequence INTEGER)',
    'CREATE TABLE memory_proposals (proposal_id TEXT, resolved_sequence INTEGER)',
    'CREATE TABLE memory_proposal_merges (merge_id TEXT)',
    'CREATE TABLE memory_notice_entries (entry_key TEXT)',
    'CREATE TABLE memory_change_notices (entry_key TEXT)',
    'CREATE TABLE memory_forgotten_evidence (evidence_key TEXT)',
  ];

  const rows = schedules.flatMap((schedule) => {
    const form = JSON.stringify({
      name: schedule.id,
      brief: 'Sum up the mail.',
      tools: schedule.tools,
    });

    return [
      `INSERT INTO task_definition_versions VALUES ('hash-${schedule.id}', '${schedule.id}', '${form}', '{}')`,
      `INSERT INTO trigger_definitions (definition_id, source_id, definition_hash, target, trigger, after) VALUES ('${schedule.id}', '${schedule.id}', 'hash-${schedule.id}', 'task', '{"schedule":{"every":"day","at":"07:30","zone":"owner","catchUp":"once"}}', 0)`,
    ];
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSQL: [...tables, ...rows],
  });

  const targetKeyFile = join(folder, 'root.key');

  writeFileSync(targetKeyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });

  return {
    runImport: async (env: Readonly<Record<string, string>>) => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'main.ts'),
          '--source',
          files.sourceDir,
          '--key-file',
          files.keyFile,
          '--fingerprint',
          files.fingerprintFile,
          '--target',
          join(folder, 'nixie.db'),
          '--target-key-file',
          targetKeyFile,
        ],
        { env: { PATH: process.env['PATH'] ?? '', ...env }, stdout: 'pipe', stderr: 'pipe' },
      );

      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);

      const outcome: unknown = stdout === '' ? null : JSON.parse(stdout);

      return { exitCode, stderr, outcome };
    },
  };
}

test('it imports a v1 source with no tasks into a fresh v2 store', async () => {
  const ctx = await setupTest([]);
  const imported = await ctx.runImport({});

  expect(imported).toMatchObject({
    exitCode: 0,
    stderr: '',
    outcome: { kind: 'imported', counts: { 'tasks.jobs': 0 } },
  });
});

test("it imports an armed v1 task schedule whose tools v2 renamed, in the owner's zone", async () => {
  const ctx = await setupTest([
    { id: 'digest', tools: ['mcp__nixie__task.list', 'mcp__nixie__reminder.set', 'time.now'] },
  ]);

  const imported = await ctx.runImport({ NIXIE_OWNER_ZONE: 'Australia/Sydney' });

  expect(imported).toMatchObject({
    exitCode: 0,
    outcome: { kind: 'imported', counts: { 'tasks.jobs': 1 } },
  });
});

test('it refuses a v1 task schedule that holds a tool a v2 task may not hold', async () => {
  const ctx = await setupTest([{ id: 'digest', tools: ['mcp__nixie__task.start'] }]);
  const imported = await ctx.runImport({});

  expect(imported).toMatchObject({
    exitCode: 2,
    outcome: {
      kind: 'refused',
      refusals: [{ code: 'task-tools-unknown', detail: expect.stringContaining('task.start') }],
    },
  });
});
