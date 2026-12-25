import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readOptionalText } from '@zgeoff/std';
import type { RunningProcess } from './types.ts';

// Lists the processes that run now. A process that ends during the read is left out, and so is a
// zombie, which holds nothing and which no signal ends.
export async function readProcesses(procFolder = '/proc'): Promise<readonly RunningProcess[]> {
  const names = await readdir(procFolder);

  const pids = names.filter((name) => /^\d+$/v.test(name));

  const processes = await Promise.all(pids.map((pid) => readProcess(procFolder, pid)));

  return processes.filter((process) => process !== null);
}

async function readProcess(procFolder: string, pid: string): Promise<RunningProcess | null> {
  try {
    const [status, commandLine] = await Promise.all([
      readOptionalText(join(procFolder, pid, 'status')),
      readOptionalText(join(procFolder, pid, 'cmdline')),
    ]);

    const uid = /^Uid:\t(?<uid>\d+)/mv.exec(status ?? '')?.groups?.['uid'];

    if (uid === undefined || commandLine === undefined || isEnded(status ?? '')) {
      return null;
    }

    const argv = commandLine.split('\0').slice(0, -1);

    return { pid: Number(pid), uid: Number(uid), argv };
  } catch (error) {
    // a process that ends between the open and the read of its file fails the read with ESRCH
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') {
      return null;
    }

    throw error;
  }
}

// A process whose first thread ended reads as a zombie too, and runs on in its other threads.
function isEnded(status: string): boolean {
  return /^State:\tZ/mv.test(status) && !/^Threads:\t(?:[2-9]|\d{2})/mv.test(status);
}
