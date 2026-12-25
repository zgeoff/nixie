import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';

const ATTEMPTS = 5;

// Lets the groups under the top one take a memory limit. A VM's top group does it at once. A
// container's own top group refuses while it holds a process itself, so they move to a group beside.
export async function enableMemoryControl(root: string): Promise<void> {
  const controlPath = join(root, 'cgroup.subtree_control');

  const enabled = await readFile(controlPath, 'utf8');

  if (enabled.split(/\s+/u).includes('memory')) {
    return;
  }

  // a process that starts meanwhile lands in the top group again
  for (let attempt = 1; attempt < ATTEMPTS; attempt += 1) {
    const written = await toSettledResult(writeFile(controlPath, '+memory'));

    if (written.status === 'fulfilled') {
      return;
    }

    await moveProcesses(root);
  }

  await writeFile(controlPath, '+memory');
}

const REST_GROUP_NAME = 'nixie-rest';

async function moveProcesses(root: string): Promise<void> {
  const rest = join(root, REST_GROUP_NAME);

  await mkdir(rest, { recursive: true });

  const pids = await readFile(join(root, 'cgroup.procs'), 'utf8');

  for (const pid of pids.split('\n').filter((line) => line !== '')) {
    // one that has ended since needs no move
    await toSettledResult(writeFile(join(rest, 'cgroup.procs'), pid));
  }
}
