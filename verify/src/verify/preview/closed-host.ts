import { WringerError } from '@wringer/core';
import type { Host } from '@wringer/core';

// A preview is reached through its link alone, so no command runs on its machine.
export const closedHost: Host = {
  kind: 'ssh',
  run: refuseCommand,
  follow: refuseCommand,
};

function refuseCommand(): Promise<never> {
  return Promise.reject(
    new WringerError('usage', {
      message: 'A preview is reached through its link alone, so no command runs on its machine.',
      hint: 'Drive the page, or run the command with `--target local`.',
    }),
  );
}
