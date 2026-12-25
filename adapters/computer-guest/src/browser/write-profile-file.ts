import type { TerminalAccount } from '../shell/terminal-account.ts';

// Writes a file of the browser's profile as the browser's own account, because a file of root's
// would stop the browser from changing it.
export async function writeProfileFile(
  path: string,
  text: string,
  account: TerminalAccount,
): Promise<void> {
  const write = Bun.spawn(
    account.wrap(['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path]),
    { stdin: Buffer.from(text), stdout: 'ignore', stderr: 'ignore' },
  );

  const exitCode = await write.exited;

  if (exitCode !== 0) {
    throw new Error("a file of the browser's profile could not be written");
  }
}
