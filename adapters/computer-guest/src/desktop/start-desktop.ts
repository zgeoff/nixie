import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { DesktopProcess } from './build-desktop-processes.ts';
import type { StaleFileLocations } from './build-stale-file-paths.ts';
import { DISPLAY } from './constants.ts';
import { removeDesktopStaleFiles } from './remove-desktop-stale-files.ts';
import type { ProcessSupervision } from './supervise-process.ts';
import { spawnProcess, superviseProcess } from './supervise-process.ts';
import type { Desktop } from './types.ts';

export interface DesktopStart {
  readonly locations: StaleFileLocations;
  readonly processes: readonly DesktopProcess[];
  readonly onDisplayExit: () => void;
  readonly log: ProcessSupervision['log'];
  readonly restoreFolder: ProcessSupervision['restoreFolder'];

  // runs the desktop's processes once the files of the last guest are gone
  readonly runProcesses?: typeof runDesktopProcesses;
}

// Clears what a guest that a sleep or a time limit ended left of its desktop, and then starts the
// desktop, because the display and the VNC server refuse to start over those files.
export async function startDesktop(start: DesktopStart): Promise<Desktop> {
  await removeDesktopStaleFiles(start.locations);

  const runProcesses = start.runProcesses ?? runDesktopProcesses;

  return runProcesses(start);
}

// Starts the display, waits until it listens, then starts the rest. A supervised process starts again
// after it exits, such as a terminal the user closed. The display's own exit is the guest's, because
// every window goes with it.
async function runDesktopProcesses(start: DesktopStart): Promise<Desktop> {
  const [displayProcess, ...rest] = start.processes;

  invariant(displayProcess !== undefined, 'the desktop starts a display first');

  const supervision: ProcessSupervision = {
    running: new Set(),
    isStopped: false,
    log: start.log,
    restoreFolder: start.restoreFolder,
  };

  const displayChild = spawnProcess(displayProcess);

  supervision.running.add(displayChild);

  ignoreRejection(
    watchDisplay(displayChild, supervision, start.onDisplayExit),
    'the exit of a child never rejects',
  );

  await waitForDisplay();

  for (const process of rest) {
    ignoreRejection(
      superviseProcess(process, supervision),
      'each failed start is logged and tried again',
    );

    // A window that opens while the window manager starts can stay without one, and the terminal app
    // then never starts its shell.
    if (process.readyPath !== undefined) {
      await waitForReady(process.name, process.readyPath, start.log);
    }
  }

  return {
    stop: () => {
      supervision.isStopped = true;

      for (const child of supervision.running) {
        child.kill('SIGTERM');
      }
    },
  };
}

async function watchDisplay(
  child: Bun.Subprocess,
  supervision: ProcessSupervision,
  onDisplayExit: () => void,
): Promise<void> {
  await child.exited;

  if (!supervision.isStopped) {
    onDisplayExit();
  }
}

const DISPLAY_WAIT_MS = 10_000;

// The display is an abstract socket, which the kernel lists in /proc/net/unix with a leading @.
async function waitForDisplay(): Promise<void> {
  const socket = `@/tmp/.X11-unix/X${DISPLAY.slice(1)}`;
  const deadlineMs = Date.now() + DISPLAY_WAIT_MS;

  while (Date.now() < deadlineMs) {
    const sockets = await readFile('/proc/net/unix', 'utf8');

    if (sockets.split('\n').some((line) => line.endsWith(socket))) {
      return;
    }

    await Bun.sleep(50);
  }

  throw new Error(`the display ${DISPLAY} did not start listening`);
}

const READY_WAIT_MS = 10_000;

// Goes on without a process that is not ready in time, because the browser needs none of them.
async function waitForReady(
  name: string,
  path: string,
  log: ProcessSupervision['log'],
): Promise<void> {
  const deadlineMs = Date.now() + READY_WAIT_MS;

  while (!existsSync(path)) {
    if (Date.now() >= deadlineMs) {
      log(`the ${name} of the desktop was not ready in time`);

      return;
    }

    await Bun.sleep(20);
  }
}
