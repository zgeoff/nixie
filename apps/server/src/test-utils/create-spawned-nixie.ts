import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestAction } from '@heynixie/actions/test-utils';
import { readTestActions } from '@heynixie/actions/test-utils';
import type { TestBackupSet } from '@heynixie/backup/test-utils';
import { readTestBackupSets } from '@heynixie/backup/test-utils';
import { startDatabase } from '@heynixie/db/database';
import { parseJSONObject } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { getDataFilePath } from '@heynixie/log/storage';
import {
  readTestRecordRows,
  readTestWriterEpoch,
  writeTestMigratedData,
} from '@heynixie/log/test-utils';
import type { TestMemoryItem } from '@heynixie/memory/test-utils';
import { readTestMemoryItems } from '@heynixie/memory/test-utils';
import type { TestLease, TestTask, TestTimer } from '@heynixie/tasks/test-utils';
import { readTestLeases, readTestTasks, readTestTimers } from '@heynixie/tasks/test-utils';
import type {
  AdvanceOptions,
  CrashHarness,
  FaultPointArm,
  FaultPointArrival,
  NixieExit,
  NixieProcess,
  ProviderDouble,
  ScriptedModel,
} from '@heynixie/testing';
import {
  startCrashHarness,
  startNixieProcess,
  startProviderDouble,
  startScriptedModel,
  waitForCondition,
} from '@heynixie/testing';
import { ignoreRejection, pick, toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import type { NixieOperationArgs } from '../part/build-nixie-operation-schemas';
import { getSandboxRootDir } from '../part/get-sandbox-root-dir';
import { buildAdvanceHelpers } from './build-advance-helpers';
import { buildServeArgs } from './build-serve-args';
import { readDataFiles } from './read-data-files';
import { readTestBundle } from './read-test-bundle';
import type { TestLogRecord } from './read-test-records';
import { readTestRecords } from './read-test-records';
import { rejectOnStartRetry } from './reject-on-start-retry';
import { removeCreatedImps } from './remove-created-imps';
import { runHostCommand } from './run-host-command';
import type {
  AdvanceSteps,
  MatchRecord,
  SpawnedNixieOptions,
  SweptState,
  TestRecord,
} from './types';
import { waitForMatch } from './wait-for-match';
import { waitForQueueCheck } from './wait-for-queue-check';
import type { BootFiles } from './write-boot-files';
import { writeBootFiles } from './write-boot-files';

export type { SpawnedNixieOptions, SweptState } from './types';

type LogLine = Readonly<Record<string, unknown>>;

interface SpawnedNixieExit {
  readonly exit: NixieExit;
  readonly records: readonly TestLogRecord[];
}

type SpawnedOperationArgs = NixieOperationArgs & { readonly arm: FaultPointArm };

interface SpawnedNixieProcess extends Omit<NixieProcess, 'request'> {
  readonly request: <Name extends keyof SpawnedOperationArgs>(
    operation: Name,
    args: SpawnedOperationArgs[Name],
  ) => Promise<unknown>;

  readonly readOutput: () => string;

  readonly waitForLogEvent: (event: string) => Promise<LogLine>;

  readonly sendStopSignal: () => Promise<void>;

  readonly waitForExit: () => Promise<SpawnedNixieExit>;
}

interface SpawnedNixieHarness {
  readonly now: () => number;

  readonly start: (faultPoints?: readonly FaultPointArm[]) => SpawnedNixieProcess;

  // Starts another release entry on the same config, data directory and doubles, and never waits
  // for ready, which a release does not reach without an impd. Given image keys, it keeps only
  // those in the release's manifest, as a rollback to that release's own manifest does.
  readonly startRelease: (entry: string, imageKeys?: readonly string[]) => SpawnedNixieProcess;

  readonly advance: (durationMs: number, options?: AdvanceOptions) => Promise<void>;
}

export interface SpawnedNixie extends BootFiles {
  readonly directory: string;
  readonly harness: SpawnedNixieHarness;
  readonly model: ScriptedModel;

  readonly provider: ProviderDouble;
  readonly readRecords: () => Promise<readonly TestRecord[]>;

  readonly waitForRecord: (matches: MatchRecord) => Promise<TestRecord>;

  readonly advanceUntilRecord: (
    stepMs: number,
    maxSteps: number,
    matches: MatchRecord,
  ) => Promise<TestRecord>;

  readonly advanceUntilArrival: (
    nixie: Pick<NixieProcess, 'waitForArrival'>,
    point: string,
    options: AdvanceSteps,
  ) => Promise<FaultPointArrival>;

  readonly readTasks: () => Promise<readonly TestTask[]>;

  readonly readLeases: () => Promise<readonly TestLease[]>;

  readonly readTimers: () => Promise<readonly TestTimer[]>;

  readonly readActions: () => Promise<readonly TestAction[]>;

  readonly readMemoryItems: () => Promise<readonly TestMemoryItem[]>;

  readonly readBackupSets: () => Promise<readonly TestBackupSet[]>;

  readonly readWriterEpoch: () => Promise<number | null>;

  // Marks a destination as known, so a rule that names `@known` covers it.
  readonly markKnownPlace: (destination: string) => Promise<void>;

  readonly waitForQueueCheck: () => Promise<void>;

  readonly waitForModelCalls: (count: number) => Promise<void>;

  readonly readSweptStates: () => readonly SweptState[];

  readonly readDataFiles: () => Promise<
    readonly { readonly name: string; readonly text: string }[]
  >;

  readonly readSandboxIDs: () => Promise<readonly string[]>;
}

// A turn runs a real guest process, which takes a few seconds on a slow host, and each
// wait ends inside the e2e lane's 15 s limit per test, so a slow turn fails on the wait it missed.
const recordTimeoutMs = 10_000;
const startMs = 1_000_000;

interface Launch {
  readonly entry: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly files: BootFiles;
}

// Starts the doubles and the crash harness, and defers each stop to the stack, so the caller decides
// when the spawned nixie goes: a test at its end, and the verify harness at its own stop.
export async function createSpawnedNixie(
  stack: AsyncDisposableStack,
  options: SpawnedNixieOptions = {},
): Promise<SpawnedNixie> {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-e2e-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const doubles = startDoubles(stack, options);

  const route =
    options.routeModel === undefined ? null : await options.routeModel(doubles.model.url);

  const files = await writeBootFiles(
    directory,
    route?.baseURL ?? doubles.model.url,
    buildBootExtras({
      ...options,
      extraConfig: [...(options.extraConfig ?? []), ...(route?.config ?? [])],
    }),
  );

  if (options.isDataEmpty !== true) {
    await writeTestMigratedData(files.dataDir);
  }

  const reader = startLogReader(files.dataDir, stack);
  const impd = options.impd;

  // after nixie stops, so it creates no imp past the removal, and before the reader closes
  if (impd !== undefined) {
    stack.defer(() => removeCreatedImps(impd, reader.readRecords));
  }

  // a start from source transpiles the whole server each time, so each start runs the test bundle
  // that the run builds once
  const launch: Launch = {
    entry: await readEntry(options),
    args: buildServeArgs(files),
    env: {
      NIXIE_TEST_PROVIDER_URL: doubles.provider.url,
      NIXIE_TEST_FETCHER: join(import.meta.dir, 'run-stub-fetcher.ts'),
      ...(options.atcURL === undefined ? {} : { NIXIE_TEST_ATC_URL: options.atcURL }),
      ...(options.isLoopGuestScripted === true ? { NIXIE_TEST_LOOP_HARNESS: '1' } : {}),
      ...(impd === undefined ? {} : { NIXIE_TEST_IMPD_TOKEN: impd.token }),
      ...(options.loopBundle === undefined ? {} : { NIXIE_TEST_LOOP_BUNDLE: options.loopBundle }),
      ...(options.googleURL === undefined ? {} : { NIXIE_TEST_GOOGLE_URL: options.googleURL }),
      ...(options.fetchSiteURL === undefined
        ? {}
        : { NIXIE_TEST_FETCH_SITE_URL: options.fetchSiteURL }),
      ...(options.googleAPI === undefined
        ? {}
        : {
            NIXIE_TEST_GOOGLE_API_URL: options.googleAPI.url,
            NIXIE_TEST_GOOGLE_API_CA: options.googleAPI.ca,
          }),
    },
    files,
  };

  const crashHarness = startCrashHarness({ ...launch, startMs });

  // AsyncDisposableStack disposes in reverse, so every nixie dies before its directory goes.
  stack.defer(() => crashHarness.stop());

  const sweep = startSweepReads(crashHarness, launch, reader);

  const startProcess = (faultPoints?: readonly FaultPointArm[]): SpawnedNixieProcess =>
    options.release === undefined ? sweep.start(faultPoints) : startRelease(launch, stack);

  const harness: SpawnedNixieHarness = {
    now: crashHarness.now,
    start: (faultPoints) => startProcess(faultPoints),
    startRelease: (entry, imageKeys) => {
      const releaseFiles = imageKeys === undefined ? files : writeReleaseFiles(files, imageKeys);

      return startRelease({ ...launch, entry, args: buildServeArgs(releaseFiles) }, stack);
    },
    advance: crashHarness.advance,
  };

  return {
    ...files,
    directory,
    harness,
    ...doubles,
    ...reader,
    readSweptStates: sweep.readSweptStates,
    waitForRecord: (matches) => waitForMatch(reader.readRecords, matches, recordTimeoutMs),
    markKnownPlace: async (destination) => {
      await runHostCommand(files.configPath, ['places', 'mark-known', destination]);
    },
    waitForQueueCheck: () => waitForQueueCheck(reader.readRecords, recordTimeoutMs),
    waitForModelCalls: (count) => waitForModelCalls(doubles.model, count),
    ...buildAdvanceHelpers(harness, reader.readRecords),
    readDataFiles: () => readDataFiles(files.dataDir),
    readSandboxIDs: () => readdir(getSandboxRootDir(files.dataDir)),
  };
}

type TestDoubles = Pick<SpawnedNixie, 'model' | 'provider'>;

// With tool search on, the scripted model searches for each deferred tool before it calls it.
function startDoubles(stack: AsyncDisposableStack, options: SpawnedNixieOptions): TestDoubles {
  const model = startScriptedModel({ isSearchFirst: options.isLoopToolSearch === true });

  stack.defer(() => model.stop());

  const provider = startProviderDouble();

  stack.defer(() => provider.stop());

  return { model, provider };
}

const defaultVoicePricePerMinute = 0.05;

function buildBootExtras(options: SpawnedNixieOptions) {
  const voicePricePerMinute =
    options.isVoiceOff === true
      ? undefined
      : (options.voicePricePerMinute ?? defaultVoicePricePerMinute);

  return {
    config: [
      ...(Object.keys(options.memoryConfig ?? {}).length === 0
        ? []
        : [
            'memory:',
            ...Object.entries(options.memoryConfig ?? {}).map(
              ([name, value]) => `  ${name}: ${String(value)}`,
            ),
          ]),
      ...(voicePricePerMinute === undefined
        ? []
        : ['voice:', '  provider: grok-voice', '  credential: deployment:speech']),
      ...(options.extraConfig ?? []),
    ],
    secrets: [
      ...(voicePricePerMinute === undefined
        ? []
        : ['connector_credentials:', '  speech: speech-key-a']),
      ...(options.extraSecrets ?? []),
    ],
    ...(voicePricePerMinute === undefined
      ? {}
      : {
          voiceYaml: `provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: ${String(voicePricePerMinute)}\n`,
        }),
    definitions: [],
    hasStarterRules: true,
    ...(options.logLevel === undefined ? {} : { logLevel: options.logLevel }),
    ...(options.modelCredential === undefined ? {} : { modelCredential: options.modelCredential }),
    ...((options.extraConfig ?? []).includes('spendStop:') ? { isGatewayPriced: true } : {}),
    ...(options.release === undefined ? {} : { sandboxAdapter: 'imp' as const }),
    ...(options.backups === undefined ? {} : { isBackupOn: options.backups }),
    ...(options.taskDefinitions === undefined ? {} : { taskDefinitions: options.taskDefinitions }),
    ...(options.skills === undefined ? {} : { skills: options.skills }),
    ...(options.extraRulesText === undefined ? {} : { extraRulesText: options.extraRulesText }),
    ...(options.isComputerOff === true ? { isComputerOff: true } : {}),
    ...(options.isCodeOff === true ? { isCodeOff: true } : {}),
    ...(options.isGoogleOff === true ? { isGoogleOff: true } : {}),
    ...(options.isDevicesOff === true ? { isDevicesOff: true } : {}),
    ...(options.isMcpOff === true ? { isMcpOff: true } : {}),
    ...toExactOptional(
      pick(options, ['conversationContextTokens', 'loopImages', 'conversationSkills']),
    ),
    ...(options.isLoopGuestScripted === true ? { isLoopGuestScripted: true } : {}),
    ...(options.isLoopToolSearch === true ? { isLoopToolSearch: true } : {}),
    ...(options.impd === undefined ? {} : { impd: options.impd }),
  };
}

type LogReader = Pick<
  SpawnedNixie,
  | 'readRecords'
  | 'readTasks'
  | 'readLeases'
  | 'readTimers'
  | 'readActions'
  | 'readMemoryItems'
  | 'readBackupSets'
  | 'readWriterEpoch'
>;

type Database = ReturnType<typeof startDatabase>;

function startLogReader(dataDir: string, stack: AsyncDisposableStack): LogReader {
  const reader: { db: Database | null; inode: number | null } = { db: null, inode: null };

  // A restore replaces the database file, and a handle on the old file reads the old log.
  const readReader = (): Database => {
    const path = getDataFilePath(dataDir, 'nixie.db');
    const inode = statSync(path, { throwIfNoEntry: false })?.ino ?? null;

    if (reader.db !== null && inode !== null && inode !== reader.inode) {
      ignoreRejection(reader.db.destroy(), 'nothing reads the old handle again');

      reader.db = null;
    }

    reader.db ??= startDatabase(path);
    reader.inode = inode;

    return reader.db;
  };

  stack.defer(() => reader.db?.destroy());

  const readWriter = (): Pick<Writer, 'db'> => ({ db: readReader() });

  return {
    readRecords: async () => {
      const rows = await readTestRecordRows(readWriter());

      return rows.map((row) => ({
        sequence: row.sequence,
        kind: row.kind,
        thread: row.thread,
        stepKey: row.step_key,
        payload: parseJSONObject(row.payload),
      }));
    },
    readTasks: () => readTestTasks(readWriter()),
    readLeases: () => readTestLeases(readWriter()),
    readTimers: () => readTestTimers(readWriter()),
    readActions: () => readTestActions(readWriter()),
    readMemoryItems: () => readTestMemoryItems(readWriter()),
    readBackupSets: () => readTestBackupSets(readWriter()),
    readWriterEpoch: () => readTestWriterEpoch(readWriter()),
  };
}

async function readEntry(options: SpawnedNixieOptions): Promise<string> {
  const given = options.release ?? options.entry;

  if (given !== undefined) {
    return given;
  }

  const bundle = await readTestBundle(true);

  return bundle.entry;
}

type SweepReader = Pick<SpawnedNixie, 'readLeases' | 'readTasks'>;

function startSweepReads(
  crashHarness: CrashHarness,
  launch: Launch,
  reader: SweepReader,
): Pick<SpawnedNixieHarness, 'start'> & Pick<SpawnedNixie, 'readSweptStates'> {
  const states: SweptState[] = [];

  return {
    start: (faultPoints = []) => {
      const nixie = crashHarness.start([...faultPoints, { point: 'test.swept' }]);

      ignoreRejection(
        readSweptState(nixie, reader, (state) => {
          states.push(state);
        }),
        'a failed read leaves nixie held at its sweep, which fails the test',
      );

      return trackSpawnedNixieProcess(nixie, launch.files);
    },
    readSweptStates: () => states,
  };
}

async function readSweptState(
  nixie: NixieProcess,
  reader: SweepReader,
  onState: (state: SweptState) => void,
): Promise<void> {
  const arrival = await nixie.waitForArrival('test.swept').catch(() => null);

  if (arrival === null) {
    return;
  }

  onState({ leases: await reader.readLeases(), tasks: await reader.readTasks() });

  nixie.release(arrival);
}

// The start's ready signal: nixie's message over the harness link, or for a release bundle, which
// has no link, its ready log line.
type ReadyWait = (waitForLogEvent: (event: string) => Promise<LogLine>) => Promise<unknown>;

function trackSpawnedNixieProcess(
  nixie: NixieProcess,
  files: BootFiles,
  waitForReady: ReadyWait = () => nixie.ready,
): SpawnedNixieProcess {
  const state = { hasExited: false };

  ignoreRejection(
    (async () => {
      await nixie.exited;

      state.hasExited = true;
    })(),
    'the exit of a process never rejects',
  );

  const readOutput = () => `${nixie.readStdout()}${nixie.readStderr()}`;

  const waitForLogEvent = async (event: string): Promise<LogLine> => {
    const readEventLine = () =>
      parseLogLines(nixie.readStdout()).find((line) => line['event'] === event);

    await waitForCondition(() => readEventLine() !== undefined || state.hasExited, {
      timeoutMs: recordTimeoutMs,
    });

    const line = readEventLine();

    if (line === undefined) {
      throw new Error(`nixie exited without the log event ${event}:\n${readOutput()}`);
    }

    return line;
  };

  const ready = rejectOnStartRetry(waitForReady(waitForLogEvent), nixie, state);

  ignoreRejection(ready, 'a test that stops nixie before it is ready never waits for ready');

  return {
    ...nixie,
    ready,
    request: (operation, args) => nixie.request(operation, args),
    readOutput,
    waitForLogEvent,
    sendStopSignal: async () => {
      nixie.signal('SIGTERM');

      await waitForLogEvent('stopping');
    },
    waitForExit: async () => {
      const exit = await nixie.exited;
      const records = await readTestRecords(files.dataDir, files.deploymentKey);

      return { exit, records };
    },
  };
}

const logLineSchema = z.record(z.string(), z.unknown()).readonly();

function parseLogLines(text: string): readonly LogLine[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => logLineSchema.parse(JSON.parse(line)));
}

// A release bundle leaves the harness link out, so it never sends ready over IPC, and its ready
// log line stands in.
function startRelease(launch: Launch, stack: AsyncDisposableStack): SpawnedNixieProcess {
  const nixie = startNixieProcess({ ...launch, clockMs: startMs });

  stack.defer(async () => {
    await nixie.kill();
  });

  return trackSpawnedNixieProcess(nixie, launch.files, (waitForLogEvent) =>
    waitForLogEvent('ready'),
  );
}

// Sync, so that startRelease hands back its process at once, as the build's own start does
function writeReleaseFiles(files: BootFiles, imageKeys: readonly string[]): BootFiles {
  const manifest = z
    .record(z.string(), z.string())
    .parse(JSON.parse(readFileSync(files.manifestPath, 'utf8')));

  // A key the build under check no longer has, such as an image kind a later release replaced,
  // still gets an image, as the manifest of the release itself would hold one.
  const kept = imageKeys.map((key) => [
    key,
    manifest[key] ?? `ghcr.io/example/nixie-${key}@sha256:${'0'.repeat(64)}`,
  ]);

  const manifestPath = join(dirname(files.manifestPath), 'release-sandbox-manifest.json');

  writeFileSync(manifestPath, JSON.stringify(Object.fromEntries(kept)));

  if (!imageKeys.includes('conversation')) {
    return { ...files, manifestPath };
  }

  // Releases that shipped a conversation image require a harness on every profile.
  // The rollback check starts the server without sending a model request.
  const text = readFileSync(files.configPath, 'utf8');

  const profile = z.object({
    model: z.string(),
    base_url: z.string(),
    credential: z.string(),
    effort: z.string(),
    prices: z.unknown(),
  });

  const models = z.looseObject({ profiles: z.object({ scripted: profile }) });
  const config = z.looseObject({ models }).parse(Bun.YAML.parse(text));

  const scripted = {
    ...config.models.profiles.scripted,
    harness: 'agent-sdk',
    auth_header: 'x-api-key',
  };

  const previous = { ...config, models: { ...config.models, profiles: { scripted } } };
  const configPath = join(dirname(files.configPath), 'release-config.yaml');

  writeFileSync(configPath, Bun.YAML.stringify(previous, null, 2));

  return { ...files, configPath, manifestPath };
}

async function waitForModelCalls(model: ScriptedModel, count: number): Promise<void> {
  await waitForCondition(
    () => model.requests.filter((request) => request.path === '/v1/messages').length >= count,
    { timeoutMs: recordTimeoutMs },
  );
}
