import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import { readStreamOutput } from '../exec/read-stream-output.ts';
import { runCommand } from '../exec/run-command.ts';
import type { ProcessIO } from '../exec/start-exec-stream.ts';
import { parseMemoryEvents } from '../memory/parse-memory-events.ts';
import type { ExecResult, ExecSpec, FileSpec, Guest, MemoryKillRead } from '../types.ts';

export type StartGuestProcess = (command: ExecSpec) => Promise<ProcessIO>;

export interface GuestProcesses {
  readonly startProcess: StartGuestProcess;
}

export type GuestFiles = Pick<Guest, 'copyIn' | 'copyOut' | 'readFilePaths' | 'readMemoryKills'>;

const COPY_IN_SCRIPT = 'mkdir -p "$(dirname "$1")" && cat > "$1"';
const LIST_SCRIPT = '[ -d "$1" ] || exit 0; cd -- "$1" && shift && find . "$@" -type f -print0';

// The file calls of every sandbox, as commands in the guest, so each adapter only starts a process.
export function buildGuestFiles(guest: GuestProcesses): GuestFiles {
  const startProcess = guest.startProcess;

  return {
    copyIn: async (files, signal) => {
      for (const file of files) {
        signal?.throwIfAborted();
        requireGuestPath(file.path);

        const io = await startProcess({ argv: ['sh', '-c', COPY_IN_SCRIPT, 'sh', file.path] });
        const result = await runCommand(io, file.content, signal);

        requireSuccess(result, `copy into ${file.path}`);
      }
    },
    copyOut: (paths, signal) =>
      Promise.all(paths.map((path) => readGuestFile(startProcess, path, signal))),
    readFilePaths: async (directory, options = {}) => {
      requireGuestPath(directory);

      const depth = options.maxDepth === undefined ? [] : ['-maxdepth', String(options.maxDepth)];

      const io = await startProcess({ argv: ['sh', '-c', LIST_SCRIPT, 'sh', directory, ...depth] });
      const result = await runCommand(io, undefined, options.signal);

      requireSuccess(result, `listing ${directory}`);

      if (result.stdout.isCut) {
        throw new Error(
          `listing ${directory} failed: the list passes ${String(EXEC_OUTPUT_LIMIT_BYTES)} bytes`,
        );
      }

      return new TextDecoder()
        .decode(result.stdout.bytes)
        .split('\0')
        .filter((path) => path !== '')
        .map((path) => path.slice('./'.length));
    },
    readMemoryKills: (signal) => readGuestMemoryKills(startProcess, signal),
  };
}

function requireGuestPath(path: string): void {
  if (!path.startsWith('/') || path.split('/').includes('..')) {
    throw new Error(`a guest path must be absolute and must not climb: ${path}`);
  }
}

function requireSuccess(result: ExecResult, action: string): void {
  if (result.code !== 0) {
    const stderr = new TextDecoder().decode(result.stderr.bytes);

    throw new Error(`${action} failed with ${result.signal ?? String(result.code)}: ${stderr}`);
  }
}

const COPY_OUT_LIMIT_BYTES = 64 * 1024 * 1024;

async function readGuestFile(
  startProcess: StartGuestProcess,
  path: string,
  signal: AbortSignal | undefined,
): Promise<FileSpec> {
  requireGuestPath(path);

  const io = await startProcess({
    argv: ['head', '-c', String(COPY_OUT_LIMIT_BYTES + 1), '--', path],
  });

  const [content, result] = await Promise.all([
    readStreamOutput(io.stdout, COPY_OUT_LIMIT_BYTES),
    runCommand({ ...io, stdout: new Blob().stream() }, undefined, signal),
  ]);

  requireSuccess(result, `copy out of ${path}`);

  if (content.isCut) {
    throw new Error(
      `copy out of ${path} failed: the file passes ${String(COPY_OUT_LIMIT_BYTES)} bytes`,
    );
  }

  return { path, content: content.bytes };
}

// A runtime can hold an exec before it starts, so an abort ends the read whether or not it started.
async function readGuestMemoryKills(
  startProcess: StartGuestProcess,
  signal: AbortSignal | undefined,
): Promise<MemoryKillRead> {
  if (signal?.aborted === true) {
    return { kind: 'failed' };
  }

  const aborted = Promise.withResolvers<MemoryKillRead>();

  const failOnAbort = (): void => {
    aborted.resolve({ kind: 'failed' });
  };

  signal?.addEventListener('abort', failOnAbort, { once: true });

  try {
    return await Promise.race([runMemoryKillsRead(startProcess, signal), aborted.promise]);
  } finally {
    signal?.removeEventListener('abort', failOnAbort);
  }
}

// A missing file prints nothing and the command still exits 0.
const MEMORY_KILLS_ARGV: readonly string[] = [
  'sh',
  '-c',
  'cat /sys/fs/cgroup/memory.events 2>/dev/null; exit 0',
];

async function runMemoryKillsRead(
  startProcess: StartGuestProcess,
  signal: AbortSignal | undefined,
): Promise<MemoryKillRead> {
  try {
    const io = await startProcess({ argv: MEMORY_KILLS_ARGV });
    const result = await runCommand(io, undefined, signal);

    return result.code === 0 && result.signal === null
      ? parseMemoryEvents(new TextDecoder().decode(result.stdout.bytes))
      : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
