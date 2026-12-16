import { STOP_GRACE_MS } from '../../constants.ts';
import type { ProcessIO } from '../../exec/start-exec-stream.ts';
import type { ExecExit, ExecSpec } from '../../types.ts';
import { pickExecExit } from './pick-exec-exit.ts';
import { runDocker } from './run-docker.ts';

export interface DockerExecTarget {
  readonly dockerPath: string;
  readonly container: string;
}

// Killing the docker client leaves its process running in the container, so each exec runs as the
// leader of its own process group, under setsid, and writes its pid to a file. A stop signals that
// group from a second exec, and destroying the sandbox ends whatever is left.
export function startDockerExec(target: DockerExecTarget, command: ExecSpec): ProcessIO {
  const pidPath = `/tmp/.nixie-exec-${crypto.randomUUID()}`;

  const child = Bun.spawn(
    [target.dockerPath, ...buildExecArgv(target.container, command, pidPath)],
    {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const sent: string[] = [];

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
    exit: readExecExit(child, sent),
    stop: () => {
      if (sent.length > 0) {
        return;
      }

      void stopGroup({ target, pidPath, child, sent });
    },
  };
}

const LAUNCH_SCRIPT = 'echo $$ > "$0"; exec "$@"';

function buildExecArgv(container: string, command: ExecSpec, pidPath: string): readonly string[] {
  const env = Object.entries(command.env ?? {}).flatMap(([name, value]) => [
    '--env',
    `${name}=${value}`,
  ]);

  const cwd = command.cwd === undefined ? [] : ['--workdir', command.cwd];

  return [
    'exec',
    '--interactive',
    ...env,
    ...cwd,
    container,
    'setsid',
    '--fork',
    '--wait',
    'sh',
    '-c',
    LAUNCH_SCRIPT,
    pidPath,
    ...command.argv,
  ];
}

async function readExecExit(child: Bun.Subprocess, sent: readonly string[]): Promise<ExecExit> {
  const code = await child.exited;

  return pickExecExit(code, sent);
}

interface GroupStop {
  readonly target: DockerExecTarget;
  readonly pidPath: string;
  readonly child: Bun.Subprocess;
  readonly sent: string[];
}

async function stopGroup(stop: GroupStop): Promise<void> {
  stop.sent.push('SIGTERM');

  await signalGroup(stop.target, stop.pidPath, 'TERM');

  const timer = Promise.withResolvers<'late'>();

  const timeout = setTimeout(() => {
    timer.resolve('late');
  }, STOP_GRACE_MS);

  const outcome = await Promise.race([stop.child.exited, timer.promise]);

  clearTimeout(timeout);

  if (outcome === 'late') {
    stop.sent.push('SIGKILL');

    await signalGroup(stop.target, stop.pidPath, 'KILL');

    stop.child.kill('SIGKILL');
  }
}

const SIGNAL_SCRIPT = '[ -f "$0" ] && kill -s "$1" -- "-$(cat "$0")" 2>/dev/null; exit 0';

async function signalGroup(
  target: DockerExecTarget,
  pidPath: string,
  signalName: string,
): Promise<void> {
  await runDocker(target.dockerPath, [
    'exec',
    target.container,
    'sh',
    '-c',
    SIGNAL_SCRIPT,
    pidPath,
    signalName,
  ]);
}
