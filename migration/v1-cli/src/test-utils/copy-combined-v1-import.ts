import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { systemIDs } from '@heynixie/nixie';
import { buildV1DoNotDisturbSQL } from '@heynixie/v1-calls/test-utils';
import { buildV1TaskCodeFiles } from '@heynixie/v1-code/test-utils';
import { buildMockV1Passkey, buildV1PasskeyContents } from '@heynixie/v1-devices/test-utils';
import { createV1GoogleContents } from '@heynixie/v1-google/test-utils';
import type { V1ConnectionSeed } from '@heynixie/v1-google/test-utils';
import { buildV1ImageSQL } from '@heynixie/v1-images/test-utils';
import type { V1ImageRow } from '@heynixie/v1-images/test-utils';
import { runImport } from '@heynixie/v1-import';
import type { ImportOutcome } from '@heynixie/v1-import';
import { buildV1Record, createV1Kept, createV1Source } from '@heynixie/v1-import/test-utils';
import { buildV1ServerSQL } from '@heynixie/v1-mcp/test-utils';
import { buildV1MemorySQL } from '@heynixie/v1-memory/test-utils';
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
import { createV1ScreensContents, writeV1Package } from '@heynixie/v1-screens/test-utils';
import type { V1ScreensFixture } from '@heynixie/v1-screens/test-utils';
import { buildV1BudgetSQL, buildV1SearchCallsSQL } from '@heynixie/v1-spending/test-utils';
import type { V1BudgetRow } from '@heynixie/v1-spending/test-utils';
import {
  buildMockV1TaskRow,
  buildMockV1TaskSource,
  buildMockV1TaskTriggerRow,
  buildMockV1VersionRow,
  buildV1TaskContents,
} from '@heynixie/v1-tasks/test-utils';
import { buildV1VaultContents } from '@heynixie/v1-vault/test-utils';
import { buildV1WalletContents } from '@heynixie/v1-wallet/test-utils';
import type { V1PurchaseFixture } from '@heynixie/v1-wallet/test-utils';
import { buildEarlierLock, createTestLockClient } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { buildImportPlan } from '../build-import-plan.ts';
import { buildCombinedMomentContents } from './build-combined-moment-contents.ts';
import { buildCombinedMoment } from './build-combined-moment.ts';
import type { CombinedV1Moment } from './build-combined-moment.ts';
import { buildCombinedPurchases } from './build-combined-purchases.ts';
import { freezeDeep } from './freeze-deep.ts';

// The v1 data the combined source holds, which a test names when its assertion depends on it.
interface CombinedV1Fixture {
  // the time the import ran at, which a test starts its own clock from
  readonly startsAtMs: number;
  readonly ownerZone: string;
  readonly limits: { readonly turns: number; readonly dollars: number };
  readonly hopLimit: number;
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
  readonly screens: Pick<V1ScreensFixture, 'widget' | 'instance' | 'device' | 'added'>;
  readonly purchases: readonly V1PurchaseFixture[];
  readonly moment: CombinedV1Moment;

  // a photo that the newest revision of the widget draws
  readonly image: V1ImageRow;
}

// What a test's own v1 held in place of the combined source's rules.
export interface CombinedV1Rules {
  readonly rules: CombinedV1Fixture['rules'];

  // the effects v1's snapshot in force held for each tool, or null for a v1 that seeded none
  readonly toolEffects: ReadonlyMap<string, readonly string[]> | null;

  // v1's connected accounts, which the combined source has none of, because a nixie that starts on
  // one asks Google about it
  readonly connections?: readonly V1ConnectionSeed[];

  // repeating reminders beside the combined source's own
  readonly repeats?: readonly MockRepeat[];
}

export interface CombinedImportCopy {
  // the test's own copy of the fixture, as the outcome is
  readonly fixture: CombinedV1Fixture;

  // the test's own copy of the import's outcome, which it may change
  readonly outcome: ImportOutcome;

  // what holds the source's one passkey, which it made at https://nixie.example
  readonly authenticator: TestAuthenticator;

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
    authenticator: combined.authenticator,
    dataPath,
    rootKeyPath,
  };
}

interface CombinedImport {
  readonly fixture: CombinedV1Fixture;
  readonly outcome: ImportOutcome;
  readonly authenticator: TestAuthenticator;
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

  const deploymentKeyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const google = await createV1GoogleContents({
    deploymentKeyText,
    connections: v1Rules?.connections ?? [],
  });

  const screens = await createV1ScreensContents({
    ...fixture.screens,
    deploymentKeyText,
    fromSequence: 200,
  });

  const authenticator = await createTestAuthenticator();

  const passkeys = buildV1PasskeyContents([
    buildMockV1Passkey({
      credentialID: authenticator.credentialID,
      publicKey: authenticator.publicKey,
      origin: 'https://nixie.example',
      label: 'Shed laptop',
      registeredAtMs: nowMs - 86_400_000,
      lastUsedAtMs: nowMs - 3_600_000,
    }),
  ]);

  const vault = await createLockedVault(deploymentKeyText, authenticator.credentialID, nowMs);

  const wallet = buildV1WalletContents(fixture.purchases, 400);
  const moment = buildCombinedMomentContents(fixture.moment);

  const files = await createV1Source(folder, {
    deploymentKeyText,
    withErasure: false,
    extraRecords: [
      ...reminders.records,
      ...screens.records,
      ...vault.records,
      ...wallet.records,
      buildV1Record({ sequence: fixture.image.sequence - 1, kind: 'tool_called' }),
    ],
    extraKeys: [...google.extraKeys, ...screens.keys, ...vault.keys],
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
      ...wallet.sealed,
      ...moment.records,
      {
        record: buildV1Record({
          sequence: fixture.image.sequence,
          kind: 'tool_result',
          parent: fixture.image.sequence - 1,
        }),
        keyID: 'c0de0000-0000-4000-8000-000000000003',
        content: '{"result":{}}',
        attachments: [await encodeTestPicture({ width: 8, height: 8 }, 'png')],
      },
    ],
    extraSQL: [
      ...buildV1RuleSQL(buildMockV1RuleSource(fixture.rules)),
      ...(toolEffects === null ? [] : buildV1SnapshotSQL(toolEffects, EMPTY_DEFINITIONS_HASH)),
      ...buildV1TaskContents(meterTasks).extraSQL,
      ...reminders.extraSQL,
      ...passkeys.extraSQL,
      ...meterFiles.sql,
      ...buildV1ImageSQL([fixture.image]),
      ...buildV1BudgetSQL(fixture.budgets),
      ...buildV1DoNotDisturbSQL(1),
      ...buildV1SearchCallsSQL(['2026-11-02']),
      ...buildV1MemorySQL({ items: [], versions: [], labels: [], keys: [] }),
      ...moment.extraSQL,
      ...buildV1ServerSQL(fixture.servers.map((server) => ({ serverID: server.name }))),
      ...google.extraSQL,
      ...sends,
      ...screens.sql,
      ...vault.extraSQL,
      ...wallet.extraSQL,
    ],
  });

  writeV1Package(files.sourceDir, fixture.screens.added);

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
      'tasks:',
      '  messaging:',
      `    hopLimit: ${fixture.hopLimit}`,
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
    plan.buildImporters({
      sourceDir: files.sourceDir,
      ownerZone: fixture.ownerZone,
      definitionsDir,
      v1ConfigFile,
    }),
    plan.target,
  );

  // A write-ahead log left beside the data file holds commits the copied file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the import left a write-ahead log');

  return {
    fixture: freezeDeep(fixture),
    outcome: freezeDeep(outcome),
    authenticator,
    data: readFileSync(dataPath),
    rootKey: readFileSync(rootKeyPath),
  };
}

function buildCombinedV1Fixture(startsAtMs: number): CombinedV1Fixture {
  return {
    startsAtMs,
    ownerZone: 'Australia/Sydney',
    limits: { turns: 40, dollars: 2 },
    hopLimit: 8,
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
      { id: 'call-day', counts: 'tool:call', micros: 1_000_000, period: 'day' },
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
    purchases: buildCombinedPurchases(startsAtMs),
    screens: {
      widget: {
        widgetID: 'tidewidget',
        revisions: [
          {
            revision: 'tiderev001',
            manifest: { name: 'Tide board' },
            files: { 'index.html': '<p>Low tide</p>' },
          },
          {
            revision: 'tiderev002',
            manifest: {
              name: 'Tide board',
              description: 'The next high tide.',
              packages: ['leaflet@1.9.4'],

              // the photo, and one that v1 holds no more
              images: ['img_heron1', 'img_eel1'],
            },
            files: { 'index.html': '<p>High tide</p>' },
          },
        ],
        published: 'tiderev002',
      },
      instance: { instanceID: 'tidejetty1', name: 'Jetty', inputs: { level: 2 } },
      device: { deviceID: 'halldevice', name: 'Hallway tablet', savedAs: 'Evening' },
      added: { spec: 'leaflet@1.9.4', files: { 'dist/map.js': 'L={}', 'dist/map.css': 'p{}' } },
    },
    moment: buildCombinedMoment(),
    image: {
      imageID: 'img_heron1',
      uuid: 'd0de0000-0000-4000-8000-000000000001',
      sequence: 231,
      source: 'photo',

      // the message that v1 still holds
      sourceSequence: 2,
      size: '8x8',
    },
  };
}

// A vault with one locked entry, whose lock the source's passkey opens. The passkey's ID stands for
// what a tap of it derives.
async function createLockedVault(deploymentKeyText: string, credentialID: string, nowMs: number) {
  const earlier = buildEarlierLock();
  const client = createTestLockClient();
  const recoveryCopy = earlier.lock.recoveryCopy;

  invariant(recoveryCopy !== null, 'the earlier lock has a recovery copy');

  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(recoveryCopy, recovery, earlier.lock.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const passkey = { kind: 'passkey', passkeyID: credentialID } as const;

  const contents = buildV1VaultContents({
    entries: [
      {
        entryID: earlier.sealed.boundTo,
        account: 'a7q2m9x4kd',
        label: 'Seed merchant',
        username: 'marlow',
        secret: earlier.sealed.value,
        lockedWith: earlier.sealed.key,
      },
    ],
    lock: earlier.lock,
    copies: [{ credentialID, copy: client.sealCopy(privateKey, passkey, earlier.lock.salt) }],
    fromSequence: 300,
    atMs: nowMs - 86_400_000,
  });

  const keys = await Promise.all(
    [...contents.kept].map(async ([keyID, kept]) => ({
      keyID,
      wrapped: await createV1Kept({ deploymentKeyText, keyID, ...kept }),
    })),
  );

  return { ...contents, keys };
}
