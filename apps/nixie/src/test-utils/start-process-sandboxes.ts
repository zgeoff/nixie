import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import {
  GUEST_TOOL_PORT,
  STOP_GRACE_MS,
  requireSandboxSpec,
  startExecStream,
} from '@heynixie/sandbox';
import type {
  ExecStream,
  ProcessIO,
  Sandbox,
  SandboxAdapter,
  SandboxSpec,
  SpawnSpec,
  ToolTargetResolver,
} from '@heynixie/sandbox';
import invariant from 'tiny-invariant';

// Sandboxes that isolate nothing: each is a folder, and each spawn is a process of this host whose
// requests reach the tool target alone. What only isolation gives, such as a memory limit, needs the
// Docker sandboxes.
export function startProcessSandboxes(toolTarget: ToolTargetResolver): SandboxAdapter {
  const held = new Map<string, Sandbox>();

  const create = async (spec: SandboxSpec): Promise<Sandbox> => {
    requireSandboxSpec(spec);
    invariant(spec.toolRoute, 'a process sandbox always has a tool route');

    const sandbox = await createProcessSandbox(spec, toolTarget, (id) => {
      held.delete(id);
    });

    held.set(sandbox.id, sandbox);

    return sandbox;
  };

  return {
    create,
    removeOwned: async (owner) => {
      const owned = [...held.values()].filter((sandbox) => sandbox.spec.owner === owner);

      await Promise.all(owned.map((sandbox) => sandbox.destroy()));

      return owned.length;
    },
    checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
  };
}

async function createProcessSandbox(
  spec: SandboxSpec,
  toolTarget: ToolTargetResolver,
  onDestroyed: (id: string) => void,
): Promise<Sandbox> {
  const id = crypto.randomUUID();
  const target = toolTarget({ id, owner: spec.owner });

  invariant('path' in target, 'a process sandbox reaches its tool target only through a socket');

  const folder = await mkdtemp(join(tmpdir(), 'nixie-process-sandbox-'));

  const socketPath = target.path;

  // where each file copied in lies on this host, by its path in the sandbox
  const hostPaths = new Map<string, string>();
  const running = new Set<ExecStream>();

  const removal: { done: Promise<void> | null } = { done: null };

  const destroy = async (): Promise<void> => {
    await Promise.all([...running].map((stream) => stream.stop()));

    await rm(folder, { recursive: true, force: true });

    onDestroyed(id);
  };

  return {
    id,
    spec,
    copyIn: async (files) => {
      for (const file of files) {
        const hostPath = join(folder, file.path);

        await mkdir(dirname(hostPath), { recursive: true });
        await writeFile(hostPath, file.content);

        hostPaths.set(file.path, hostPath);
      }
    },
    spawn: (command) => {
      invariant(removal.done === null, 'the process sandbox is destroyed');

      const argv = buildHostArgv(command.argv, hostPaths, socketPath);
      const stream = startExecStream(spawnProcess(argv, command, folder), command.maxMessageBytes);

      running.add(stream);

      return Promise.resolve(stream);
    },
    toolRoute: () => Promise.resolve({ url: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}` }),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
    exec: rejectUnheld,
    copyOut: rejectUnheld,
    readFilePaths: rejectUnheld,
    destroy: () => {
      removal.done ??= destroy();

      return removal.done;
    },
  };
}

// Bun's bundler does not follow a file started by its path, so a bundled build puts it beside itself.
const ROUTE_FILE = import.meta.url.endsWith('.ts')
  ? 'route-guest-fetch.ts'
  : 'route-guest-fetch.js';

const ROUTE_PRELOAD = new URL(ROUTE_FILE, import.meta.url).pathname;

// Points the argument that names a copied file at the host's copy, and loads the tool route into
// the Bun process that runs it.
function buildHostArgv(
  argv: readonly string[],
  hostPaths: ReadonlyMap<string, string>,
  socketPath: string,
): readonly string[] {
  return argv.flatMap((argument) => {
    const hostPath = hostPaths.get(argument);

    return hostPath === undefined
      ? [argument]
      : [`--preload=${ROUTE_PRELOAD}`, hostPath, socketPath];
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

  const stopping: { killer: ReturnType<typeof setTimeout> | null } = { killer: null };

  const waitForExit = async () => {
    await child.exited;

    if (stopping.killer !== null) {
      clearTimeout(stopping.killer);
    }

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
      if (stopping.killer !== null || child.exitCode !== null || child.signalCode !== null) {
        return;
      }

      child.kill('SIGTERM');

      stopping.killer = setTimeout(() => {
        child.kill('SIGKILL');
      }, STOP_GRACE_MS);
    },
  };
}

function rejectUnheld(): Promise<never> {
  return Promise.reject(new Error('a process sandbox only copies files in and spawns'));
}
