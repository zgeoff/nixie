import type {
  ExecResult,
  FileSpec,
  RunSpec,
  Sandbox,
  SandboxAdapter,
  SandboxSpec,
} from '../types.ts';

// Each step a test controls. A step left out answers at once: exec exits 0 with no output,
// copyOut returns no files, and destroy succeeds.
export interface StubSandboxSteps {
  readonly create?: (spec: SandboxSpec) => Promise<void>;
  readonly exec?: (command: RunSpec, signal?: AbortSignal) => Promise<ExecResult>;
  readonly copyOut?: (paths: readonly string[]) => Promise<readonly FileSpec[]>;
  readonly destroy?: (id: string) => Promise<void>;
}

export interface StubSandboxes {
  readonly adapter: SandboxAdapter;

  // each adapter and sandbox call in order, such as "create stub-1" and "destroyed stub-1"
  readonly calls: string[];
}

// A sandbox adapter with no runtime behind it, for a test of a caller's timing and cleanup.
export function buildStubSandboxes(steps: StubSandboxSteps = {}): StubSandboxes {
  const calls: string[] = [];
  const state = { count: 0 };

  const adapter: SandboxAdapter = {
    create: async (spec) => {
      state.count += 1;

      const id = `stub-${String(state.count)}`;

      calls.push(`create ${id}`);

      await steps.create?.(spec);

      calls.push(`created ${id}`);

      return buildStubSandbox(id, spec, steps, calls);
    },
    removeOwned: (owner) => {
      calls.push(`remove-owned ${owner}`);

      return Promise.resolve(0);
    },
    checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
  };

  return { adapter, calls };
}

function buildStubSandbox(
  id: string,
  spec: SandboxSpec,
  steps: StubSandboxSteps,
  calls: string[],
): Sandbox {
  return {
    id,
    spec,
    exec: (command, signal) => {
      calls.push(`exec ${id} ${command.argv[0] ?? ''}`);

      return steps.exec?.(command, signal) ?? Promise.resolve(buildStubExit());
    },
    spawn: () => Promise.reject(new Error('the stub sandbox spawns nothing')),
    copyIn: () => Promise.resolve(),
    copyOut: (paths) => {
      calls.push(`copy-out ${id}`);

      return steps.copyOut?.(paths) ?? Promise.resolve([]);
    },
    readFilePaths: () => Promise.resolve([]),
    toolRoute: () => Promise.resolve(null),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
    destroy: async () => {
      calls.push(`destroy ${id}`);

      await steps.destroy?.(id);

      calls.push(`destroyed ${id}`);
    },
  };
}

function buildStubExit(): ExecResult {
  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  return { code: 0, signal: null, stdout: empty, stderr: empty, durationMs: 0 };
}
