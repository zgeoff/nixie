import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SpeechLayer } from '@heynixie/calls';
import type { Clock } from '@heynixie/clock';
import { countTextTokens } from '@heynixie/compaction';
import type { LogRecord } from '@heynixie/log/records';
import { writeTestMigratedData } from '@heynixie/log/test-utils';
import type { LogFields, LogLevel, Logger } from '@heynixie/logger';
import type { SandboxRecorder, ToolTargetResolver } from '@heynixie/sandbox';
import type { ReceivedFrame, StubGuestSandboxes } from '@heynixie/sandbox/test-utils';
import { buildStubGuestSandboxes } from '@heynixie/sandbox/test-utils';
import type { ScriptedModel } from '@heynixie/testing';
import { startScriptedModel, waitForCondition } from '@heynixie/testing';
import {
  readTestToolNames,
  sendTestToolCall,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { runCLI } from '../cli/run-cli';
import type { SandboxAdapterOptions } from '../sandbox/create-sandbox-adapter';
import type { TestCredentialSite } from '../server/build-test-credential-checks';
import type { FetchPage } from './build-fetch-page-sandboxes';
import { buildFetchPageSandboxes } from './build-fetch-page-sandboxes';
import type { BootSeeder } from './build-seeder';
import { buildBootSeeder } from './build-seeder';
import { buildServeArgs } from './build-serve-args';
import { readDataFiles } from './read-data-files';
import { readTestRecords } from './read-test-records';
import type { BootFileExtras, BootFiles } from './write-boot-files';
import { writeBootFiles } from './write-boot-files';

export interface InProcessNixieOptions {
  readonly extraConfig?: readonly string[];

  readonly extraSecrets?: readonly string[];

  readonly extraDefinitions?: readonly string[];

  // task definitions and skills that the first seed reads
  readonly taskDefinitions?: NonNullable<BootFileExtras['taskDefinitions']>;
  readonly skills?: NonNullable<BootFileExtras['skills']>;

  readonly logLevel?: NonNullable<BootFileExtras['logLevel']>;

  readonly roleModelURLs?: NonNullable<BootFileExtras['roleModelURLs']>;

  readonly selectableModelURLs?: NonNullable<BootFileExtras['selectableModelURLs']>;

  readonly modelCredential?: NonNullable<BootFileExtras['modelCredential']>;

  // The definitions carry the starter rules, so a turn's tool calls meet the same rules a
  // deployment starts with. False leaves the definitions with no rule, for a test that writes its
  // own.
  readonly hasStarterRules?: boolean;

  // Rules written beside the starter rules, in a file of their own
  readonly extraRulesText?: string;

  // Leave the section of the computer or the code tool out of the config, and its image out of the
  // manifest.
  readonly isComputerOff?: boolean;
  readonly isCodeOff?: boolean;
  readonly isGoogleOff?: boolean;
  readonly isDevicesOff?: boolean;
  readonly isMcpOff?: boolean;

  // Pages that web.fetch serves, because the fetch guest refuses every address a test can serve.
  // With none, a fetch sandbox goes to the stub guest like any other.
  readonly fetchPages?: readonly FetchPage[];

  // A loopback site that every credential request goes to, over the connection a release build
  // opens, in place of the mock network.
  readonly credentialSite?: TestCredentialSite;

  // A clock that the server's writer, and the work that reads it, run on in place of the system
  // clock, so a test advances a wait instead of sitting through it.
  readonly clock?: Clock;

  // The speech layer that the server's calls go through. With none, the server wires no adapter.
  readonly speech?: SpeechLayer;

  // Runs on the migrated data before the first start, so a test seeds state without a restart.
  readonly beforeStart?: (files: BootFiles, seed: BootSeeder) => Promise<void>;
}

type TestLogEvent = Readonly<Record<string, unknown>> & {
  readonly event: string;
  readonly level: LogLevel;
};

interface TestToolResult {
  readonly name: string;

  readonly result: string;
}

type RunBeforeCleanup = <T>(work: () => Promise<T>) => Promise<T>;

export interface InProcessNixie extends BootFiles {
  readonly directory: string;
  readonly model: ScriptedModel;

  readonly guest: StubGuestSandboxes;

  readonly toolResults: readonly TestToolResult[];

  readonly readToolNames: (received: ReceivedFrame) => Promise<readonly string[]>;

  // The tool list as the guest's model reads it: each tool's name, description and schemas.
  readonly readTools: (received: ReceivedFrame) => Promise<readonly unknown[]>;

  // Calls a tool as the guest of a turn does, and returns the result text.
  readonly callTool: (
    received: ReceivedFrame,
    name: string,
    input: Readonly<Record<string, unknown>>,
  ) => Promise<string>;

  readonly readLogEvents: () => readonly TestLogEvent[];

  readonly waitForLogEvent: (event: string) => Promise<TestLogEvent>;

  readonly signalStop: () => void;
  readonly exited: Promise<number>;

  readonly waitForExit: () => Promise<{ readonly exitCode: number; readonly records: LogRecord[] }>;

  readonly startAgain: () => InProcessNixie;

  readonly readRuns: () => readonly InProcessNixie[];

  readonly runBeforeCleanup: RunBeforeCleanup;

  readonly readDataFiles: () => Promise<
    readonly { readonly name: string; readonly text: string }[]
  >;
}

export function startInProcessNixie(options: InProcessNixieOptions = {}): Promise<InProcessNixie> {
  const stack = new AsyncDisposableStack();

  const runBeforeCleanup = makeRunBeforeCleanup(stack);

  return runBeforeCleanup(() => startFirstRun(options, stack, runBeforeCleanup));
}

// Bun reports a rejection that reaches a timed-out test's body as an unhandled error, so work that
// ends after the test finished never settles for its caller.
function makeRunBeforeCleanup(stack: AsyncDisposableStack): RunBeforeCleanup {
  const running = new Set<Promise<unknown>>();

  const state = { hasFinished: false };

  onTestFinished(async () => {
    state.hasFinished = true;

    await Promise.allSettled(running);
    await stack.disposeAsync();
  });

  return async (work) => {
    if (state.hasFinished) {
      return Promise.withResolvers<never>().promise;
    }

    const started = work();

    running.add(started);

    const [settled] = await Promise.allSettled([started]);

    running.delete(started);

    if (state.hasFinished) {
      return Promise.withResolvers<never>().promise;
    }

    if (settled.status === 'rejected') {
      throw settled.reason;
    }

    return settled.value;
  };
}

async function startFirstRun(
  options: InProcessNixieOptions,
  stack: AsyncDisposableStack,
  runBeforeCleanup: RunBeforeCleanup,
): Promise<InProcessNixie> {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-main-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const model = startScriptedModel();

  stack.defer(() => model.stop());

  // the stub guest answers the turn frames of the conversation guest, which only the Agent SDK
  // harness sends
  const files = await writeBootFiles(directory, model.url, {
    harness: 'agent-sdk',
    config: options.extraConfig ?? [],
    secrets: options.extraSecrets ?? [],
    definitions: options.extraDefinitions ?? [],
    hasStarterRules: options.hasStarterRules ?? true,
    ...(options.extraRulesText === undefined ? {} : { extraRulesText: options.extraRulesText }),
    ...(options.taskDefinitions === undefined ? {} : { taskDefinitions: options.taskDefinitions }),
    ...(options.skills === undefined ? {} : { skills: options.skills }),
    ...(options.isComputerOff === true ? { isComputerOff: true } : {}),
    ...(options.isCodeOff === true ? { isCodeOff: true } : {}),
    ...(options.isGoogleOff === true ? { isGoogleOff: true } : {}),
    ...(options.isDevicesOff === true ? { isDevicesOff: true } : {}),
    ...(options.isMcpOff === true ? { isMcpOff: true } : {}),
    ...(options.logLevel === undefined ? {} : { logLevel: options.logLevel }),
    ...(options.roleModelURLs === undefined ? {} : { roleModelURLs: options.roleModelURLs }),
    ...(options.selectableModelURLs === undefined
      ? {}
      : { selectableModelURLs: options.selectableModelURLs }),
    ...(options.modelCredential === undefined ? {} : { modelCredential: options.modelCredential }),
  });

  await writeTestMigratedData(files.dataDir);

  await options.beforeStart?.(files, buildBootSeeder(files));

  const host = buildRunHost();
  const toolResults: TestToolResult[] = [];

  const guest = buildStubGuestSandboxes({
    recorder: host.recorder,
    callTool: async (call) => {
      const result = await sendTestToolCall({
        target: host.toolTarget({ id: call.sandboxID, owner: call.owner }),
        token: call.token,
        name: call.name,
        input: call.input,
      });

      toolResults.push({ name: call.name, result });

      return result;
    },
    countTokens: countTextTokens,
  });

  return startNixieRun({
    directory,
    model,
    files,
    guest,
    toolResults,
    host,
    fetchPages: options.fetchPages ?? [],
    credentialSite: options.credentialSite ?? null,
    speech: options.speech ?? null,
    clock: options.clock ?? null,
    stack,
    runBeforeCleanup,
    runs: [],
  });
}

interface RunHost {
  readonly recorder: SandboxRecorder;
  readonly toolTarget: ToolTargetResolver;

  readonly attach: (options: SandboxAdapterOptions) => void;
}

// The stub guest outlives each run, as a sandbox host outlives nixie, so it reaches the recorder and
// the tool endpoint of the run that started last.
function buildRunHost(): RunHost {
  const current: { options: SandboxAdapterOptions | null } = { options: null };

  const getOptions = () => {
    invariant(current.options, 'no nixie run has created its sandbox adapter');

    return current.options;
  };

  return {
    recorder: {
      write: (event) => getOptions().recorder.write(event),
      readRow: (adapter, sandboxID) => getOptions().recorder.readRow(adapter, sandboxID),
      list: (adapter, owner) => getOptions().recorder.list(adapter, owner),
    },
    toolTarget: (sandbox) => getOptions().toolTarget(sandbox),
    attach: (options) => {
      current.options = options;
    },
  };
}

interface InProcessNixieFiles {
  readonly directory: string;
  readonly model: ScriptedModel;
  readonly files: BootFiles;
  readonly guest: StubGuestSandboxes;
  readonly toolResults: readonly TestToolResult[];
  readonly host: RunHost;
  readonly fetchPages: readonly FetchPage[];
  readonly credentialSite: TestCredentialSite | null;
  readonly speech: SpeechLayer | null;
  readonly clock: Clock | null;

  readonly stack: AsyncDisposableStack;
  readonly runBeforeCleanup: RunBeforeCleanup;

  readonly runs: InProcessNixie[];
}

function startNixieRun(start: InProcessNixieFiles): InProcessNixie {
  const events: TestLogEvent[] = [];
  const stopSignal = Promise.withResolvers<string>();
  const state = { hasExited: false };

  const log: Logger = (event, fields: LogFields = {}, level = 'info') => {
    events.push({ ...fields, event, level });
  };

  const runServe = async () => {
    try {
      return await runCLI(buildServeArgs(start.files), {
        log,
        print: () => {},
        waitForSignal: () => stopSignal.promise,
        ...(start.credentialSite === null ? {} : { credentialSite: start.credentialSite }),
        ...(start.speech === null ? {} : { speech: start.speech }),
        ...(start.clock === null ? {} : { clock: start.clock }),
        createSandboxAdapter: (options) => {
          start.host.attach(options);

          return start.fetchPages.length === 0
            ? start.guest.adapter
            : buildFetchPageSandboxes(start.guest.adapter, start.fetchPages);
        },
      });
    } finally {
      state.hasExited = true;
    }
  };

  const exited = runServe();
  const findEvent = (event: string) => events.find((logged) => logged.event === event);

  const run: InProcessNixie = {
    ...start.files,
    directory: start.directory,
    model: start.model,
    guest: start.guest,
    toolResults: start.toolResults,
    readToolNames: (received) => {
      invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

      return readTestToolNames({
        target: start.host.toolTarget({ id: received.sandboxID, owner: received.owner }),
        token: received.frame.tools.token,
      });
    },
    readTools: (received) => {
      invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

      const route = {
        target: start.host.toolTarget({ id: received.sandboxID, owner: received.owner }),
        token: received.frame.tools.token,
      };

      return withTestToolClient(route, async (client) => {
        const listed = await client.listTools();

        return listed.tools;
      });
    },
    callTool: (received, name, input) => {
      invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

      return sendTestToolCall({
        target: start.host.toolTarget({ id: received.sandboxID, owner: received.owner }),
        token: received.frame.tools.token,
        name,
        input,
      });
    },
    readLogEvents: () => events,
    waitForLogEvent: async (event) => {
      await waitForCondition(() => findEvent(event) !== undefined || state.hasExited);

      const logged = findEvent(event);

      if (logged === undefined) {
        throw new Error(`nixie exited without the log event ${event}`);
      }

      return logged;
    },
    signalStop: () => {
      stopSignal.resolve('SIGTERM');
    },
    exited,
    waitForExit: async () => {
      const exitCode = await exited;
      const records = await readTestRecords(start.files.dataDir, start.files.deploymentKey);

      return { exitCode, records };
    },
    readDataFiles: () => readDataFiles(start.files.dataDir),
    startAgain: () => startNixieRun(start),
    readRuns: () => start.runs,
    runBeforeCleanup: start.runBeforeCleanup,
  };

  start.runs.push(run);

  start.stack.defer(async () => {
    stopSignal.resolve('SIGTERM');

    await exited;
  });

  return run;
}
