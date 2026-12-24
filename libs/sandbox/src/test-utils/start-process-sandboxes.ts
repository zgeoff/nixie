import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { STOP_GRACE_MS } from '../constants.ts';
import { startExecStream } from '../exec/start-exec-stream.ts';
import type { ProcessIO } from '../exec/start-exec-stream.ts';
import { requireSandboxSpec } from '../sandbox/require-sandbox-spec.ts';
import type { AnswerGuest, ExecStream, Guest, SandboxRuntime, SpawnSpec } from '../types.ts';

export interface ProcessSandboxes extends SandboxRuntime {
  // Whether a sandbox was made under the ID and is not destroyed, by this process or an earlier one.
  readonly probeHeld: (id: string) => boolean;
}

// What this process runs for one awake sandbox.
interface AwakeSandbox {
  // The server that runs the sandbox's answer, or null for a sandbox with none.
  readonly server: Bun.Server<undefined> | null;
  readonly streams: Set<ExecStream>;
}

// A runtime whose sandboxes isolate nothing: each is a folder, and each spawn is a process of this
// host whose requests reach the sandbox's answer alone. The folders lie in the given one, and
// outlive the process that made them, as sandboxes do. What only isolation gives, such as a memory limit, needs the Docker runtime.
export function startProcessSandboxes(folder: string): ProcessSandboxes {
  const awake = new Map<string, AwakeSandbox>();

  const toFolder = (id: string): string => join(folder, `nixie-process-sandbox-${id}`);

  const wake = (id: string, answer: AnswerGuest | null): Guest => {
    const sandbox = awake.get(id) ?? { server: serveAnswer(answer), streams: new Set() };

    awake.set(id, sandbox);

    return buildProcessGuest(toFolder(id), sandbox);
  };

  const rest = async (id: string): Promise<void> => {
    const sandbox = awake.get(id);

    awake.delete(id);

    await Promise.all([...(sandbox?.streams ?? [])].map((stream) => stream.stop()));
    await sandbox?.server?.stop(true);
  };

  return {
    networks: ['none'],
    probeHeld: (id) => existsSync(toFolder(id)),
    create: async (id, spec, answer) => {
      requireSandboxSpec(spec);

      await mkdir(toFolder(id));

      return wake(id, answer);
    },
    open: (id, _spec, answer) => {
      const guest = existsSync(toFolder(id)) ? wake(id, answer) : null;

      return Promise.resolve(guest);
    },
    sleep: rest,
    destroy: async (id) => {
      await rest(id);
      await rm(toFolder(id), { recursive: true, force: true });
    },
    ping: () => Promise.resolve(),
    takeImage: () => Promise.resolve(),
  };
}

function serveAnswer(answer: AnswerGuest | null): Bun.Server<undefined> | null {
  return answer === null
    ? null
    : Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        idleTimeout: 0,
        development: false,
        fetch: answer,
      });
}

function buildProcessGuest(folder: string, sandbox: AwakeSandbox): Guest {
  return {
    copyIn: async (files) => {
      for (const file of files) {
        const hostPath = join(folder, file.path);

        await mkdir(dirname(hostPath), { recursive: true });
        await writeFile(hostPath, file.content);
      }
    },
    spawn: (command) => {
      const argv = resolveHostArgv(command.argv, folder, sandbox.server?.port ?? null);
      const stream = startExecStream(spawnProcess(argv, command, folder), command.maxMessageBytes);

      sandbox.streams.add(stream);

      return Promise.resolve(stream);
    },
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
    exec: rejectUnheld,
    copyOut: rejectUnheld,
    readFilePaths: rejectUnheld,
  };
}

// Bun's bundler does not follow a file started by its path, so a bundled build puts it beside itself.
const ROUTE_FILE = import.meta.url.endsWith('.ts')
  ? 'route-guest-fetch.ts'
  : 'route-guest-fetch.js';

const ROUTE_PRELOAD = new URL(ROUTE_FILE, import.meta.url).pathname;

// Points the argument that names a copied file at the host's copy, and loads the route to the
// answer into the Bun process that runs it.
function resolveHostArgv(
  argv: readonly string[],
  folder: string,
  answerPort: number | null,
): readonly string[] {
  return argv.flatMap((argument) => {
    const hostPath = join(folder, argument);

    if (!isAbsolute(argument) || !existsSync(hostPath)) {
      return [argument];
    }

    invariant(answerPort !== null, 'a process sandbox runs a script only beside an answer');

    return [`--preload=${ROUTE_PRELOAD}`, hostPath, String(answerPort)];
  });
}

function spawnProcess(argv: readonly string[], command: SpawnSpec, folder: string): ProcessIO {
  const child = Bun.spawn([...argv], {
    cwd: folder,
    env: {
      ...command.env,
      HOME: folder,
      PATH: [dirname(process.execPath), command.env?.['PATH'] ?? ''].join(delimiter),
    },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const stopping: { cancelKill: (() => void) | null } = { cancelKill: null };

  const waitForExit = async () => {
    await child.exited;

    stopping.cancelKill?.();
    const signal = child.signalCode;

    return { code: child.exitCode, signal: signal === null ? null : String(signal) };
  };

  return {
    stdout: child.stdout,
    stderr: child.stderr,
    write: async (bytes) => {
      await child.stdin.write(bytes);
      await child.stdin.flush();
    },
    closeStdin: async () => {
      await child.stdin.end();
    },
    exit: waitForExit(),
    stop: () => {
      if (stopping.cancelKill !== null || child.exitCode !== null || child.signalCode !== null) {
        return;
      }

      child.kill('SIGTERM');

      // A process takes real time to stop, whatever the clock of the test says.
      stopping.cancelKill = systemClock.schedule(() => {
        child.kill('SIGKILL');
      }, STOP_GRACE_MS);
    },
  };
}

function rejectUnheld(): Promise<never> {
  return Promise.reject(new Error('a process sandbox only copies files in and spawns'));
}
