import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/kernel/test-utils';
import { systemIDs } from '@heynixie/nixie';
import { buildV1TaskCodeFiles } from '@heynixie/v1-code/test-utils';
import { buildV1ImageSQL } from '@heynixie/v1-images/test-utils';
import { runImport } from '@heynixie/v1-import';
import type { ImportOutcome } from '@heynixie/v1-import';
import { buildV1Record, createV1Source } from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import { buildV1ServerSQL } from '@heynixie/v1-mcp/test-utils';
import { buildV1MemorySQL } from '@heynixie/v1-memory/test-utils';
import { buildV1MomentSQL } from '@heynixie/v1-moments/test-utils';
import {
  buildV1ReminderContents,
  buildV1ReminderSource,
  buildV1RepeatSource,
} from '@heynixie/v1-reminders/test-utils';
import type { MockRepeat } from '@heynixie/v1-reminders/test-utils';
import {
  buildMockV1RuleSource,
  buildV1RuleSQL,
  buildV1SnapshotSQL,
} from '@heynixie/v1-rules/test-utils';
import { buildV1BudgetSQL } from '@heynixie/v1-spending/test-utils';
import type { V1BudgetRow } from '@heynixie/v1-spending/test-utils';
import {
  buildMockV1TaskRow,
  buildMockV1TaskSource,
  buildMockV1TaskTriggerRow,
  buildMockV1VersionRow,
  buildV1TaskContents,
} from '@heynixie/v1-tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildImportPlan } from '../build-import-plan.ts';

// The v1 data the combined source holds, which a test names when its assertion depends on it.
interface CombinedV1Fixture {
  // the time the import ran at, which a test starts its own clock from
  readonly startsAtMs: number;
  readonly ownerZone: string;
  readonly limits: { readonly turns: number; readonly dollars: number };
  readonly rules: readonly Readonly<{ id: string } & Record<string, unknown>>[];
  readonly budgets: readonly V1BudgetRow[];
  readonly reminders: readonly {
    readonly reminderID: string;
    readonly name: string;
    readonly atMs: number;
    readonly origin: 'conversation' | 'migration';
  }[];
  readonly tasks: readonly {
    readonly taskID: string;
    readonly definitionID: string;
    readonly tools: readonly string[];
    readonly schedule: Readonly<Record<string, unknown>>;
  }[];
  readonly servers: readonly { readonly name: string; readonly about: string }[];
  readonly files: readonly {
    readonly fileID: string;
    readonly taskID: string;
    readonly path: string;
    readonly text: string;
    readonly sentTo: string | null;
  }[];

  // The moment that v1 kept of its conversation, from the user's first message to the reply that
  // sends a file, with a message that v1 lost and a tool use between them.
  readonly moment: {
    readonly momentID: string;
    readonly shortID: string;
    readonly title: string;
    readonly note: string;
    readonly reflection: {
      readonly reflectionID: string;
      readonly model: string;
      readonly text: string;
    };
    readonly toolUse: {
      readonly tool: string;
      readonly input: Readonly<Record<string, unknown>>;
      readonly result: Readonly<Record<string, unknown>>;
    };
  };
}

// What a test's own v1 held in place of the combined source's rules.
export interface CombinedV1Rules {
  readonly rules: CombinedV1Fixture['rules'];

  // the effects v1's snapshot in force held for each tool, or null for a v1 that seeded none
  readonly toolEffects: ReadonlyMap<string, readonly string[]> | null;

  // repeating reminders beside the combined source's own
  readonly repeats?: readonly MockRepeat[];
}

export interface CombinedImportCopy {
  // the test's own copy of the fixture, as the outcome is
  readonly fixture: CombinedV1Fixture;

  // the test's own copy of the import's outcome, which it may change
  readonly outcome: ImportOutcome;

  // the test's own copy of the imported store and its root key
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

// Copies the combined v1 import, which runs once per test process, since it takes most of a test's
// time limit. Nothing changes the shared one: each test gets its own copies, and the original is
// frozen. A test that gives its own v1 rules gets an import of its own.
export async function copyCombinedV1Import(
  folder: string,
  v1Rules: CombinedV1Rules | null = null,
): Promise<CombinedImportCopy> {
  const combined = await (v1Rules === null ? startSharedImport() : createCombinedImport(v1Rules));

  const rootKeyPath = join(folder, 'root.key');
  const dataPath = join(folder, 'v2', 'nixie.db');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(dataPath, combined.data, { mode: 0o600 });
  writeFileSync(rootKeyPath, combined.rootKey, { mode: 0o600 });

  return {
    fixture: structuredClone(combined.fixture),
    outcome: structuredClone(combined.outcome),
    dataPath,
    rootKeyPath,
  };
}

interface CombinedImport {
  readonly fixture: CombinedV1Fixture;
  readonly outcome: ImportOutcome;
  readonly data: Uint8Array;
  readonly rootKey: Uint8Array;
}

let imported: Promise<CombinedImport> | null = null;

function startSharedImport(): Promise<CombinedImport> {
  imported ??= createCombinedImport(null);

  return imported;
}

async function createCombinedImport(v1Rules: CombinedV1Rules | null): Promise<CombinedImport> {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-combined-'));

  try {
    return await writeCombinedImport(folder, v1Rules);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// v1's hash of a definitions folder that holds no file.
const EMPTY_DEFINITIONS_HASH = new Bun.CryptoHasher('sha256')
  .update('nixie-definitions-v1\n')
  .digest('hex');

async function writeCombinedImport(
  folder: string,
  v1Rules: CombinedV1Rules | null,
): Promise<CombinedImport> {
  const combined = buildCombinedV1Fixture(Date.parse('2026-03-02T12:00:00Z'));
  const fixture = v1Rules === null ? combined : { ...combined, rules: v1Rules.rules };
  const toolEffects = v1Rules?.toolEffects ?? null;
  const nowMs = fixture.startsAtMs;
  const [task] = fixture.tasks;

  invariant(task !== undefined, 'the fixture holds a task');

  const meterTasks = buildMockV1TaskSource({
    tasks: [buildMockV1TaskRow({ task_id: task.taskID, definition_id: task.definitionID })],
    versions: [
      buildMockV1VersionRow({
        definition_hash: 'h-meter',
        definition_id: task.definitionID,
        form: JSON.stringify({ name: 'Meter', brief: 'Read the water meter.', tools: task.tools }),
      }),
    ],
    triggers: [
      buildMockV1TaskTriggerRow({
        definition_id: task.definitionID,
        definition_hash: 'h-meter',
        trigger: JSON.stringify({ schedule: task.schedule }),
        after: nowMs - 86_400_000,
      }),
    ],
  });

  const meterFiles = buildV1TaskCodeFiles({
    taskID: task.taskID,
    sequence: 10,
    files: fixture.files.map((file) => ({
      fileID: file.fileID,
      path: file.path,
      text: file.text,
      mediaType: file.path.endsWith('.csv') ? 'text/csv' : 'text/plain',
    })),
  });

  const reminderSource = buildV1ReminderSource(
    fixture.reminders.map((reminder, index) => ({
      reminderID: reminder.reminderID,
      shortID: `r${index}x`,
      name: reminder.name,
      note: '',
      at: new Date(reminder.atMs).toISOString(),
      setAtMs: nowMs - 7_200_000,
      origin: reminder.origin,
      after: 'nothing',
    })),
    {},
    11,
  );

  const lastSequence = reminderSource.records.at(-1)?.sequence ?? 11;
  const repeatSource = buildV1RepeatSource(v1Rules?.repeats ?? [], lastSequence);

  const reminders = buildV1ReminderContents({
    ...reminderSource,
    reminders: [...reminderSource.reminders, ...repeatSource.reminders],
    versions: [...reminderSource.versions, ...repeatSource.versions],
    definitions: [...reminderSource.definitions, ...repeatSource.definitions],
    sourceKeys: [...reminderSource.sourceKeys, ...repeatSource.sourceKeys],
    records: [...reminderSource.records, ...repeatSource.records],
  });

  const sentReply = buildV1Record({ sequence: 11, kind: 'model.reply', thread: 'conversation' });

  const sends = fixture.files.flatMap((file) =>
    file.sentTo === null
      ? []
      : [`insert into code_file_sends values (11, '${file.fileID}', '${file.sentTo}')`],
  );

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: false,
    extraRecords: reminders.records,
    extraSealedRecords: [
      {
        record: meterFiles.record,
        keyID: 'c0de0000-0000-4000-8000-000000000001',
        content: meterFiles.content,
        attachments: meterFiles.attachments,
      },
      {
        record: sentReply,
        keyID: 'c0de0000-0000-4000-8000-000000000002',
        content: '{"text":"Here is the meter log."}',
      },
      ...buildMomentRecords(fixture.moment),
    ],
    extraSQL: [
      ...buildV1RuleSQL(buildMockV1RuleSource(fixture.rules)),
      ...(toolEffects === null ? [] : buildV1SnapshotSQL(toolEffects, EMPTY_DEFINITIONS_HASH)),
      ...buildV1TaskContents(meterTasks).extraSQL,
      ...reminders.extraSQL,
      ...meterFiles.sql,
      ...buildV1ImageSQL([]),
      ...buildV1BudgetSQL(fixture.budgets),
      ...buildV1MemorySQL({ items: [], versions: [], labels: [], keys: [] }),
      ...buildV1MomentSQL({
        moments: [
          {
            momentID: fixture.moment.momentID,
            shortID: fixture.moment.shortID,
            thread: 'conversation',
            firstSequence: 2,
            lastSequence: 11,
            state: 'active',
            keptSequence: 900,
          },
        ],
        reflections: [
          {
            reflectionID: fixture.moment.reflection.reflectionID,
            momentID: fixture.moment.momentID,
          },
        ],
        links: [],
      }),
      ...buildV1ServerSQL(fixture.servers.map((server) => ({ serverID: server.name }))),
      ...sends,
    ],
  });

  const v1ConfigFile = join(folder, 'config.yaml');
  const limits = `{ turns: ${fixture.limits.turns}, dollars: ${fixture.limits.dollars} }`;

  writeFileSync(
    v1ConfigFile,
    [
      'models:',
      '  limits:',
      '    taskRun:',
      `      default: ${limits}`,
      'mcp:',
      '  servers:',
      ...fixture.servers.map((server) => `    ${server.name}: { description: ${server.about} }`),
      '',
    ].join('\n'),
  );

  // The import checks the definitions folder against the last seed, and takes none from a v1 with none.
  const definitionsDir = toolEffects === null ? null : join(folder, 'definitions');

  if (definitionsDir !== null) {
    mkdirSync(definitionsDir);
  }

  const rootKeyPath = join(folder, 'root.key');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });

  const dataPath = join(folder, 'v2', 'nixie.db');
  const plan = buildImportPlan({ clock: manualClock(nowMs), ids: systemIDs });

  const outcome = await runImport(
    { ...files, targetPath: dataPath, targetKeyFile: rootKeyPath },
    plan.buildImporters({ ownerZone: fixture.ownerZone, definitionsDir, v1ConfigFile }),
    plan.target,
  );

  // A write-ahead log left beside the data file holds commits the copied file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the import left a write-ahead log');

  return {
    fixture: freezeDeep(fixture),
    outcome: freezeDeep(outcome),
    data: readFileSync(dataPath),
    rootKey: readFileSync(rootKeyPath),
  };
}

function buildCombinedV1Fixture(startsAtMs: number): CombinedV1Fixture {
  return {
    startsAtMs,
    ownerZone: 'Australia/Sydney',
    limits: { turns: 40, dollars: 2 },
    rules: [
      { id: 'no-revoke', outcome: 'deny', tools: ['devices.revoke'] },
      { id: 'no-memory-writes', outcome: 'deny', effects: ['memory_write'] },
      { id: 'ask-schedules', outcome: 'ask', effects: ['schedule'] },
      { id: 'ask-spends', outcome: 'ask', effects: ['spend'] },
      { id: 'reads', outcome: 'allow', effects: ['read'] },
      { id: 'no-health', outcome: 'deny', checks: [{ arg: 'topic', op: 'eq', value: 'Health' }] },
      {
        id: 'keep-fern',
        outcome: 'deny',
        tools: ['memory.retire'],
        checks: [{ arg: 'itemID', op: 'eq', value: 'kfern' }],
      },
    ],
    budgets: [
      { id: 'web.search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
    ],
    reminders: [
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000071',
        name: 'Overdue call',
        atMs: startsAtMs - 3_600_000,
        origin: 'conversation',
      },
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000072',
        name: 'Future walk',
        atMs: startsAtMs + 86_400_000,
        origin: 'migration',
      },
    ],
    tasks: [
      {
        taskID: 'meterrun01',
        definitionID: 'meter',
        tools: ['reminder.set', 'time.now'],
        schedule: {
          every: 'day',
          window: { from: '07:00', until: '17:00' },
          idleMinutes: 30,
          zone: 'owner',
          catchUp: 'once',
        },
      },
    ],
    servers: [{ name: 'orchard', about: 'Counts the trees.' }],
    files: [
      {
        fileID: 'meterlog01',
        taskID: 'meterrun01',
        path: 'out/log.txt',
        text: 'reading 412',
        sentTo: 'conversation',
      },
      {
        fileID: 'meterraw01',
        taskID: 'meterrun01',
        path: 'out/raw.csv',
        text: '412,413',
        sentTo: null,
      },
    ],
    moment: {
      momentID: 'aaaaaaaa-0000-4000-8000-000000000081',
      shortID: 'meterplan1',
      title: 'Why the meter gets read by hand',
      note: 'Ask again when the new meter comes.',
      reflection: { reflectionID: 'refl000001', model: 'brook-large', text: 'The reader broke.' },
      toolUse: {
        tool: 'notebook.read',
        input: { noteID: 'meternote1' },
        result: { body: 'Read it by hand.' },
      },
    },
  };
}

// The sealed records of the moment, and of the tool use inside it.
function buildMomentRecords(moment: CombinedV1Fixture['moment']): readonly V1SealedRecord[] {
  const use = moment.toolUse;
  const written = moment.reflection;

  const buildEdit = (editedBy: string, change: unknown) => ({
    kind: 'moment_edited',
    thread: editedBy === 'model' ? 'conversation' : null,
    payload: { momentID: moment.momentID, editedBy, change },
  });

  return [
    buildSealedRecord(
      6,
      {
        kind: 'tool_called',
        thread: 'conversation',
        payload: { callID: 'call-1', tool: use.tool },
      },
      { input: use.input },
    ),
    buildSealedRecord(
      7,
      {
        kind: 'tool_result',
        thread: 'conversation',
        parent: 6,
        payload: { callID: 'call-1', outcome: 'result' },
      },
      { result: use.result },
    ),
    buildSealedRecord(
      900,
      {
        kind: 'moment_kept',
        thread: 'conversation',
        payload: {
          momentID: moment.momentID,
          firstSequence: 2,
          lastSequence: 11,
          keptBy: 'model',
        },
      },
      { title: moment.title },
    ),
    buildSealedRecord(901, buildEdit('owner', { kind: 'note' }), { note: moment.note }),
    buildSealedRecord(
      902,
      buildEdit('model', {
        kind: 'reflection',
        reflectionID: written.reflectionID,
        model: written.model,
      }),
      { reflection: written.text },
    ),
  ];
}

interface WordedRecord {
  readonly kind: string;
  readonly thread: string | null;
  readonly parent?: number;
  readonly payload: unknown;
}

function buildSealedRecord(
  sequence: number,
  record: WordedRecord,
  content: unknown,
): V1SealedRecord {
  return {
    record: buildV1Record({ ...record, sequence, payload: JSON.stringify(record.payload) }),
    keyID: `c0de0000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    content: JSON.stringify(content),
  };
}

function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) {
      freezeDeep(item);
    }

    Object.freeze(value);
  }

  return value;
}
