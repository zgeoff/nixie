import { rm } from 'node:fs/promises';
import { join } from 'node:path';

const here = import.meta.dir;

export type Env = Record<string, string | undefined>;
export type Host = Bun.Subprocess<'ignore', 'pipe', 'inherit'>;
export type Guest = Bun.Subprocess<'ignore', 'pipe', 'pipe'>;

export interface GuestEnd {
  readonly exitCode: number | null;
  // the line the guest prints when its turn settles, or '' when it ended without one
  readonly settled: string;
  readonly stderr: string;
}

// Starts the host on the folder and waits until it listens.
export async function startHost(folder: string, env: Env): Promise<Host> {
  await rm(join(folder, 'store.sock'), { force: true });
  const host = Bun.spawn(['bun', '--define', 'NIXIE_TEST_BUILD=false', join(here, 'run-host.ts'), folder], {
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const reader = host.stdout.getReader();
  await reader.read();
  reader.releaseLock();

  return host;
}

export function startGuest(folder: string, env: Env): Guest {
  return Bun.spawn(['bun', join(here, 'run-guest.ts'), folder], {
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

// Waits for the guest to end, and kills it when it has not ended after `limitMs`.
export async function readGuestEnd(guest: Guest, limitMs = 90_000): Promise<GuestEnd> {
  const stderr = new Response(guest.stderr).text();
  const stdout = new Response(guest.stdout).text();
  const finished = await Promise.race([guest.exited.then(() => true), Bun.sleep(limitMs).then(() => false)]);

  if (!finished) {
    guest.kill('SIGKILL');
    await guest.exited;
  }

  const line = (await stdout).trim().split('\n').findLast((text) => text.startsWith('{'));

  return {
    exitCode: finished ? guest.exitCode : null,
    settled: guest.exitCode === 0 && line !== undefined ? line : '',
    stderr: (await stderr).trim(),
  };
}

export async function stopProcess(process: Host | Guest): Promise<void> {
  process.kill('SIGKILL');
  await process.exited;
}
