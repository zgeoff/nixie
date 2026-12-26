import type { DesktopAccount } from './constants.ts';

// A command that drops to an account before it runs.
export function toAccountArgv(account: DesktopAccount, argv: readonly string[]): string[] {
  return [
    'setpriv',
    `--reuid=${String(account.uid)}`,
    `--regid=${String(account.gid)}`,
    '--clear-groups',
    '--',
    ...argv,
  ];
}
