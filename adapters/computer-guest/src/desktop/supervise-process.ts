import type { DesktopProcess } from './build-desktop-processes.ts';

export interface ProcessSupervision {
  readonly running: Set<Bun.Subprocess>;
  isStopped: boolean;

  readonly log: (line: string) => void;

  // creates a process's working folder again when it is gone, because no process starts without it
  readonly restoreFolder: (folder: string) => Promise<void>;
}

const RESTART_DELAY_MS = 1000;

// Starts a process again after it exits, and tries again when it can't start.
export async function superviseProcess(
  process: DesktopProcess,
  supervision: ProcessSupervision,
  delayMs = RESTART_DELAY_MS,
): Promise<void> {
  let lastFailure: string | null = null;

  while (!supervision.isStopped) {
    try {
      await runProcess(process, supervision);

      lastFailure = null;

      if (!process.isSupervised) {
        return;
      }
    } catch (error) {
      const restoreFailure = await restoreProcessFolder(process, supervision);

      const failure = `${getMessage(error)}${restoreFailure === null ? '' : `, and could not restore its folder: ${restoreFailure}`}`;

      // a process that never starts would log the same line on each try
      if (failure !== lastFailure) {
        supervision.log(`the desktop could not start its ${process.name}: ${failure}`);
      }

      lastFailure = failure;
    }

    await Bun.sleep(delayMs);
  }
}

export function spawnProcess(process: DesktopProcess): Bun.Subprocess {
  return Bun.spawn([...process.argv], {
    env: process.env,
    ...(process.cwd === undefined ? {} : { cwd: process.cwd }),
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: process.stderr,
  });
}

async function runProcess(process: DesktopProcess, supervision: ProcessSupervision): Promise<void> {
  const child = spawnProcess(process);

  supervision.running.add(child);

  await child.exited;

  supervision.running.delete(child);
}

async function restoreProcessFolder(
  process: DesktopProcess,
  supervision: ProcessSupervision,
): Promise<string | null> {
  if (process.cwd === undefined) {
    return null;
  }

  try {
    await supervision.restoreFolder(process.cwd);

    return null;
  } catch (error) {
    return getMessage(error);
  }
}

function getMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
