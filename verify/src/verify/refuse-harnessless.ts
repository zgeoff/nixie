import { WringerError } from '@wringer/core';

// These commands use the harness, or its nixie's host, and only `local` runs them on this machine.
export function refuseHarnessless(target: string, command: string): void {
  if (target !== 'local') {
    throw new WringerError('usage', {
      message: `\`${command}\` needs the harness, which only the local target runs`,
      hint: 'Run the command with `--target local`.',
    });
  }
}
