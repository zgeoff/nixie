import { HostSilentError } from '@heynixie/sandbox';
import type {
  AnswerGuest,
  ExecResult,
  Guest,
  HostForward,
  MemoryKillRead,
  RunSpec,
  RuntimeSpec,
  SandboxRuntime,
} from '@heynixie/sandbox';

interface FakeSandbox {
  readonly spec: RuntimeSpec;
  readonly files: Map<string, string>;
  isAwake: boolean;

  // What the guest's port reaches while the sandbox is awake, and null while nothing listens.
  answer: AnswerGuest | null;

  // The other ports of the guest, and what each reaches on the host, while it is awake.
  forwards: readonly HostForward[];
}

export type RuntimeMoment =
  | 'create'
  | 'created'
  | 'destroy'
  | 'destroyed'
  | 'sleep'
  | 'open'
  | 'copy-out';

// Runs one command in an awake sandbox, with the files it holds by path, which the command may
// change. The signal aborts when the caller stops the command.
export type FakeExec = (
  command: RunSpec,
  files: Map<string, string>,
  signal: AbortSignal | undefined,
) => Promise<ExecResult>;

export interface FakeRuntime {
  readonly runtime: SandboxRuntime;

  // Every sandbox the runtime holds, whoever made it. It outlives the host that a test restarts.
  readonly held: Map<string, FakeSandbox>;

  // Runs at each step, so a test can fail one, or never answer as a process that died does.
  at: (moment: RuntimeMoment, id: string) => Promise<void>;

  // By default, commands exit 0. The studio's file listing prints the files on the disk.
  exec: FakeExec;

  // Set, nothing answers at the host, and every call fails with this message.
  silence: string | null;

  // Whether a ping, a take of an image, or a read of a guest's memory kills, never answers.
  hangsOnPing: boolean;
  hangsOnImages: boolean;
  hangsOnMemoryRead: boolean;

  // The images the host refuses to take.
  readonly refusedImages: Set<string>;

  // The count of memory kills that every guest gives, or null for guests that keep none.
  memoryKills: number | null;
}

// A sandbox runtime in memory, whose sandboxes hold files as a disk does, and listen for their
// answer while awake as a real runtime does.
export function createFakeRuntime(
  networks: SandboxRuntime['networks'] = ['none', 'public', 'hosts'],
): FakeRuntime {
  const held = new Map<string, FakeSandbox>();

  const reach = async (moment: RuntimeMoment, id: string): Promise<void> => {
    throwIfSilent();

    await fake.at(moment, id);
  };

  const throwIfSilent = (): void => {
    if (fake.silence !== null) {
      throw new HostSilentError(fake.silence);
    }
  };

  const fake: FakeRuntime = {
    held,
    silence: null,
    hangsOnPing: false,
    hangsOnImages: false,
    hangsOnMemoryRead: false,
    refusedImages: new Set(),
    memoryKills: null,
    at: () => Promise.resolve(),
    exec: (command, files) => {
      const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

      const bytes =
        command.argv[0] === 'list-studio-files'
          ? new TextEncoder().encode([...files.keys()].join('\0'))
          : empty.bytes;

      return Promise.resolve({
        code: 0,
        signal: null,
        stdout: { bytes, totalBytes: bytes.length, isCut: false },
        stderr: empty,
        durationMs: 0,
      });
    },
    runtime: {
      networks,
      create: async (id, spec, answer, forwards = []) => {
        await reach('create', id);

        held.set(id, { spec, files: new Map(), isAwake: true, answer, forwards });

        await fake.at('created', id);

        return buildGuest(fake, id);
      },
      open: async (id, _spec, answer, forwards = []) => {
        await reach('open', id);

        const sandbox = held.get(id);

        if (sandbox === undefined) {
          return null;
        }

        sandbox.isAwake = true;
        sandbox.answer = answer;
        sandbox.forwards = forwards;

        return buildGuest(fake, id);
      },
      sleep: async (id) => {
        await reach('sleep', id);

        const sandbox = held.get(id);

        if (sandbox !== undefined) {
          sandbox.isAwake = false;
          sandbox.answer = null;
          sandbox.forwards = [];
        }
      },
      destroy: async (id) => {
        await reach('destroy', id);

        held.delete(id);

        await fake.at('destroyed', id);
      },
      ping: () => (fake.hangsOnPing ? new Promise(() => {}) : Promise.try(throwIfSilent)),
      takeImage: (image) =>
        Promise.try(async () => {
          throwIfSilent();

          if (fake.hangsOnImages) {
            await new Promise(() => {});
          }

          if (fake.refusedImages.has(image)) {
            throw new Error(`the host refused ${image}`);
          }
        }),
    },
  };

  return fake;
}

function buildGuest(fake: FakeRuntime, id: string): Guest {
  const held = fake.held;

  // A sandbox that went, or sleeps, runs nothing.
  const readAwake = (): FakeSandbox => {
    const sandbox = held.get(id);

    if (sandbox?.isAwake !== true) {
      throw new Error('the sandbox is gone or asleep');
    }

    return sandbox;
  };

  return {
    exec: (command, signal) => Promise.try(() => fake.exec(command, readAwake().files, signal)),
    spawn: () => Promise.reject(new Error('the fake sandbox spawns nothing')),
    copyIn: (files) =>
      Promise.try(() => {
        for (const file of files) {
          readAwake().files.set(file.path, new TextDecoder().decode(file.content));
        }
      }),
    copyOut: async (paths) => {
      await fake.at('copy-out', id);

      return paths.map((path) => ({
        path,
        content: new TextEncoder().encode(readAwake().files.get(path) ?? ''),
      }));
    },
    readMemoryKills: () => {
      const read: MemoryKillRead =
        fake.memoryKills === null
          ? { kind: 'unsupported' }
          : { kind: 'count', kills: fake.memoryKills };

      return fake.hangsOnMemoryRead ? new Promise(() => {}) : Promise.resolve(read);
    },
  };
}
