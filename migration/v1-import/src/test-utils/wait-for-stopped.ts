import { readFileSync } from 'node:fs';

// Resolves once the process is stopped (state T in /proc), as after it sends itself SIGSTOP.
export async function waitForStopped(pid: number): Promise<void> {
  const readIsStopped = () =>
    readFileSync(`/proc/${String(pid)}/stat`, 'utf8')
      .split(') ')[1]
      ?.startsWith('T') ?? false;

  while (!readIsStopped()) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}
