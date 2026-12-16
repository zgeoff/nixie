import { EXEC_OUTPUT_LIMIT_BYTES, GUEST_TOOL_PORT } from '../../constants.ts';
import { readStreamOutput } from '../../exec/read-stream-output.ts';
import { runCommand } from '../../exec/run-command.ts';
import { startExecStream } from '../../exec/start-exec-stream.ts';
import { parseMemoryEvents } from '../../memory/parse-memory-events.ts';
import type {
  ExecResult,
  ExecSpec,
  FileSpec,
  MemoryKillRead,
  ReadFilePathsOptions,
  Sandbox,
  SandboxSpec,
  ToolRoute,
} from '../../types.ts';
import type { DockerExecTarget } from './start-docker-exec.ts';
import { startDockerExec } from './start-docker-exec.ts';

export interface DockerSandboxContext {
  readonly target: DockerExecTarget;
  readonly id: string;
  readonly spec: SandboxSpec;
  readonly destroy: () => Promise<void>;
}

export function buildDockerSandbox(ctx: DockerSandboxContext): Sandbox {
  return {
    id: ctx.id,
    spec: ctx.spec,
    exec: (command, signal) =>
      runCommand(startDockerExec(ctx.target, command), command.stdin, signal),
    spawn: (command) =>
      Promise.resolve(
        startExecStream(startDockerExec(ctx.target, command), command.maxMessageBytes),
      ),
    copyIn: (files) => writeGuestFiles(ctx.target, files),
    copyOut: (paths) => Promise.all(paths.map((path) => readGuestFile(ctx.target, path))),
    readFilePaths: (directory, options) => readGuestFilePaths(ctx.target, directory, options),
    toolRoute: () => Promise.resolve(pickToolRoute(ctx.spec)),
    readMemoryKills: (signal) => readGuestMemoryKills(ctx.target, signal),
    destroy: ctx.destroy,
  };
}

async function writeGuestFiles(
  target: DockerExecTarget,
  files: readonly FileSpec[],
): Promise<void> {
  for (const file of files) {
    requireGuestPath(file.path);

    const result = await runFileCommand(
      target,
      { argv: ['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', file.path] },
      file.content,
    );

    requireSuccess(result, `copy into ${file.path}`);
  }
}

function requireGuestPath(path: string): void {
  if (!path.startsWith('/') || path.split('/').includes('..')) {
    throw new Error(`a guest path must be absolute and must not climb: ${path}`);
  }
}

function runFileCommand(
  target: DockerExecTarget,
  command: ExecSpec,
  stdin?: Uint8Array,
): Promise<ExecResult> {
  return runCommand(startDockerExec(target, command), stdin, undefined);
}

function requireSuccess(result: ExecResult, action: string): void {
  if (result.code !== 0) {
    const stderr = new TextDecoder().decode(result.stderr.bytes);

    throw new Error(`${action} failed with ${result.signal ?? String(result.code)}: ${stderr}`);
  }
}

const COPY_OUT_LIMIT_BYTES = 64 * 1024 * 1024;

async function readGuestFile(target: DockerExecTarget, path: string): Promise<FileSpec> {
  requireGuestPath(path);

  const io = startDockerExec(target, {
    argv: ['head', '-c', String(COPY_OUT_LIMIT_BYTES + 1), '--', path],
  });

  const [content, result] = await Promise.all([
    readStreamOutput(io.stdout, COPY_OUT_LIMIT_BYTES),
    runCommand({ ...io, stdout: new Blob().stream() }, undefined, undefined),
  ]);

  requireSuccess(result, `copy out of ${path}`);

  if (content.isCut) {
    throw new Error(`copy out of ${path} failed: the file passes ${COPY_OUT_LIMIT_BYTES} bytes`);
  }

  return { path, content: content.bytes };
}

const LIST_SCRIPT = '[ -d "$1" ] || exit 0; cd -- "$1" && shift && find . "$@" -type f -print0';

async function readGuestFilePaths(
  target: DockerExecTarget,
  directory: string,
  options: ReadFilePathsOptions = {},
): Promise<readonly string[]> {
  requireGuestPath(directory);

  const depth = options.maxDepth === undefined ? [] : ['-maxdepth', String(options.maxDepth)];

  const result = await runFileCommand(target, {
    argv: ['sh', '-c', LIST_SCRIPT, 'sh', directory, ...depth],
  });

  requireSuccess(result, `listing ${directory}`);

  if (result.stdout.isCut) {
    throw new Error(
      `listing ${directory} failed: the list passes ${EXEC_OUTPUT_LIMIT_BYTES} bytes`,
    );
  }

  return new TextDecoder()
    .decode(result.stdout.bytes)
    .split('\0')
    .filter((path) => path !== '')
    .map((path) => path.slice('./'.length));
}

function pickToolRoute(spec: SandboxSpec): ToolRoute | null {
  return spec.toolRoute ? { url: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}` } : null;
}

// A missing file prints nothing and the command still exits 0.
const MEMORY_KILLS_ARGV = ['sh', '-c', 'cat /sys/fs/cgroup/memory.events 2>/dev/null; exit 0'];

async function readGuestMemoryKills(
  target: DockerExecTarget,
  signal: AbortSignal | undefined,
): Promise<MemoryKillRead> {
  if (signal?.aborted === true) {
    return { kind: 'failed' };
  }

  try {
    const result = await runCommand(
      startDockerExec(target, { argv: MEMORY_KILLS_ARGV }),
      undefined,
      signal,
    );

    return result.code === 0 && result.signal === null
      ? parseMemoryEvents(new TextDecoder().decode(result.stdout.bytes))
      : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
