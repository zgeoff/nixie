import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { budgetProjections } from '@heynixie/budgets';
import type { Clock } from '@heynixie/clock';
import { countTextTokens } from '@heynixie/compaction';
import type { Definitions, Log, Projection } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { buildSandboxRecorder, sandboxesProjection } from '@heynixie/sandbox';
import type { ReceivedFrame, StubGuestSandboxes } from '@heynixie/sandbox/test-utils';
import { buildStubGuestSandboxes } from '@heynixie/sandbox/test-utils';
import type { RunSettings } from '@heynixie/tasks/runs';
import type { TasksContext } from '@heynixie/tasks/task';
import { tasksProjections } from '@heynixie/tasks/task';
import type { TestDefinitionStore } from '@heynixie/tasks/test-utils';
import {
  buildTestDefinitionStore,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import type { ToolDefinition, ToolEndpoint, ToolSource } from '@heynixie/tools/definition';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import {
  readTestToolNames,
  sendTestToolCall,
  testToolTextValues,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';

interface TestToolResult {
  readonly name: string;

  readonly result: string;
}

export interface TestSessionHost {
  readonly dataDir: string;
  readonly context: TasksContext;

  // the versions and run policies that the context's definition readers answer with
  readonly definitionStore: TestDefinitionStore;

  readonly sandboxes: SandboxAdapter;
  readonly guest: StubGuestSandboxes;

  readonly toolResults: readonly TestToolResult[];

  // the endpoint that serves the sandboxes' tool calls
  readonly endpoint: ToolEndpoint;

  readonly readToolNames: (received: ReceivedFrame) => Promise<readonly string[]>;

  readonly socketDir: string;

  readonly defer: (stop: () => Promise<void>) => void;
}

export interface TestSessionHostOptions {
  readonly projections?: readonly Projection[];
  readonly clock?: Clock;
  readonly runSettings?: RunSettings;

  // the tools the endpoint serves, each allowed by the starter's rules; with none, every call is
  // denied
  readonly tools?: readonly ToolDefinition[];

  // the sources the registry reads besides its own tools, such as a proxy's servers
  readonly sources?: readonly ToolSource[];

  // A log that another part of the test already writes, such as a proxy's, which the host then
  // shares with its own tasks. The log's projections must hold the tasks, budget and sandbox ones.
  readonly shared?: {
    readonly log: Log;
    readonly clock: Clock;
    readonly definitions: () => Definitions;
  };
}

export async function startTestSessionHost(
  options: TestSessionHostOptions = {},
): Promise<TestSessionHost> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-session-host-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const log: Log =
    options.shared === undefined ? await startOwnLog(stack, dataDir, options) : options.shared.log;

  const clock = options.shared?.clock ?? log.writer.clock;
  const definitions = options.shared?.definitions ?? (() => ({ snapshotHash: 'sha256:test' }));
  const definitionStore = buildTestDefinitionStore();

  const context: TasksContext = {
    log,
    clock,
    definitions,
    runSettings: options.runSettings ?? buildTestRunSettings(),
    runners: buildTestTaskRunners(),
    readDefinitionVersion: definitionStore.readDefinitionVersion,
    readDefinitionRunPolicy: definitionStore.readDefinitionRunPolicy,
    readDefinitionNextFire: definitionStore.readDefinitionNextFire,
  };

  const socketDir = join(dataDir, 'tools');

  const registry = buildToolRegistry(
    options.tools ?? [],
    testToolTextValues,
    options.sources ?? [],
  );

  const endpoint = await startToolEndpoint({
    logger: () => {},
    socketDir,
    registry,
    decide:
      options.tools === undefined
        ? decideDenyAll
        : readStarterDecisionPoint(
            (tool) => registry.findTool(tool)?.definition.declaration ?? null,
          ),
    log,
    definitions: context.definitions,

    // the server checks the step's lease here; a host test runs one step at a time, never stale
    requireStepHeld: () => Promise.resolve(),
    queue: {
      enqueue: () => Promise.reject(new Error('the host serves no tool, so nothing is queued')),
      readRepeat: () => Promise.resolve(null),
      readOpenRepeat: () => Promise.resolve(null),
      readOpenAsk: () => Promise.resolve(null),
      waitForOutcome: () => Promise.resolve(null),
    },
  });

  stack.defer(() => endpoint.stop());

  const toolResults: TestToolResult[] = [];

  const guest = buildStubGuestSandboxes({
    recorder: buildSandboxRecorder({ log, definitions: context.definitions }),
    callTool: async (call) => {
      const result = await sendTestToolCall({
        target: endpoint.getToolTarget({ id: call.sandboxID, owner: call.owner }),
        token: call.token,
        name: call.name,
        input: call.input,
      });

      toolResults.push({ name: call.name, result });

      return result;
    },
    countTokens: countTextTokens,
  });

  return {
    dataDir,
    context,
    definitionStore,
    sandboxes: guest.adapter,
    guest,
    toolResults,
    endpoint,
    readToolNames: (received) => {
      invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

      return readTestToolNames({
        target: endpoint.getToolTarget({ id: received.sandboxID, owner: received.owner }),
        token: received.frame.tools.token,
      });
    },
    socketDir,
    defer: (stop) => {
      stack.defer(stop);
    },
  };
}

async function startOwnLog(
  stack: AsyncDisposableStack,
  dataDir: string,
  options: TestSessionHostOptions,
): Promise<Log> {
  const writer = await startTestWriter({
    dataDir,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
  });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...budgetProjections,
      ...tasksProjections,
      sandboxesProjection,
      ...(options.projections ?? []),
    ],
  };
}

function decideDenyAll(): ReturnType<Parameters<typeof startToolEndpoint>[0]['decide']> {
  return Promise.resolve({
    decision: {
      outcome: 'deny',
      stage: 1,
      rule: null,
      destinations: [],
      snapshot: 'sha256:test',
    },
    sentence: 'No tool is registered.',
  });
}
