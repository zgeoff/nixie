import { stat } from 'node:fs/promises';
import type { TerminalAccount } from './terminal-account.ts';

// Reads a file as the account that owns its folder, so a link or a hard link that the account left
// there never reaches more than the account itself can.
export async function readAccountFile(
  account: TerminalAccount,
  path: string,
  maxBytes: number,
): Promise<Uint8Array | 'missing' | 'too-large'> {
  const info = await stat(path).catch(() => null);

  if (info === null || !info.isFile()) {
    return 'missing';
  }

  if (info.size > maxBytes) {
    return 'too-large';
  }

  // a file that grew meanwhile is read no further
  const read = Bun.spawn(account.wrap(['head', '-c', String(maxBytes + 1), '--', path]), {
    env: { PATH: process.env['PATH'] ?? '' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const content = await new Response(read.stdout).bytes();

  const exitCode = await read.exited;

  if (exitCode !== 0) {
    return 'missing';
  }

  return content.byteLength > maxBytes ? 'too-large' : content;
}
