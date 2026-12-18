import type { ExecResult, Guest, RuntimeSpec, SandboxRuntime } from '@heynixie/sandbox';

export interface FakeSandbox {
  readonly spec: RuntimeSpec;
  readonly files: Map<string, string>;
  isAwake: boolean;
}

export type RuntimeMoment = 'create' | 'created' | 'destroy' | 'destroyed' | 'sleep' | 'open';

export interface FakeRuntime {
  readonly runtime: SandboxRuntime;

  // Every sandbox the runtime holds, whoever made it. It outlives the host that a test restarts.
  readonly held: Map<string, FakeSandbox>;

  // Runs at each step, so a test can fail one, or never answer as a process that died does.
  at: (moment: RuntimeMoment, id: string) => Promise<void>;
}

// A sandbox runtime in memory, whose sandboxes hold files as a disk does.
export function createFakeRuntime(
  networks: SandboxRuntime['networks'] = ['none', 'public', 'hosts'],
): FakeRuntime {
  const held = new Map<string, FakeSandbox>();

  const fake: FakeRuntime = {
    held,
    at: () => Promise.resolve(),
    runtime: {
      networks,
      create: async (id, spec) => {
        await fake.at('create', id);

        held.set(id, { spec, files: new Map(), isAwake: true });

        await fake.at('created', id);

        return buildGuest(held, id);
      },
      open: async (id) => {
        await fake.at('open', id);

        const sandbox = held.get(id);

        if (sandbox === undefined) {
          return null;
        }

        sandbox.isAwake = true;

        return buildGuest(held, id);
      },
      sleep: async (id) => {
        await fake.at('sleep', id);

        const sandbox = held.get(id);

        if (sandbox !== undefined) {
          sandbox.isAwake = false;
        }
      },
      destroy: async (id) => {
        await fake.at('destroy', id);

        held.delete(id);

        await fake.at('destroyed', id);
      },
    },
  };

  return fake;
}

function buildGuest(held: ReadonlyMap<string, FakeSandbox>, id: string): Guest {
  // A sandbox that went, or sleeps, runs nothing.
  const readAwake = (): FakeSandbox => {
    const sandbox = held.get(id);

    if (sandbox?.isAwake !== true) {
      throw new Error('the sandbox is gone or asleep');
    }

    return sandbox;
  };

  return {
    exec: () =>
      Promise.try((): ExecResult => {
        readAwake();

        const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

        return { code: 0, signal: null, stdout: empty, stderr: empty, durationMs: 0 };
      }),
    spawn: () => Promise.reject(new Error('the fake sandbox spawns nothing')),
    copyIn: (files) =>
      Promise.try(() => {
        for (const file of files) {
          readAwake().files.set(file.path, new TextDecoder().decode(file.content));
        }
      }),
    copyOut: (paths) =>
      Promise.try(() =>
        paths.map((path) => ({
          path,
          content: new TextEncoder().encode(readAwake().files.get(path) ?? ''),
        })),
      ),
    readFilePaths: () => Promise.try(() => [...readAwake().files.keys()]),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
  };
}
