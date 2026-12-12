import { join } from 'node:path';
import type { HarnessGuest } from '@heynixie/models';
import type { GuestCommand, SandboxAdapter } from '@heynixie/sandbox';
import { isTestSandbox } from '@heynixie/sandbox';

export function buildGuestCommand(
  adapter: Pick<SandboxAdapter, 'id'>,
  guest: HarnessGuest,
): GuestCommand {
  const file = guest.entries.turn;

  if (isTestSandbox(adapter)) {
    return {
      argv: [
        process.execPath,
        join(import.meta.dir, `../../../../guests/${guest.package}/src/${file}.ts`),
      ],
      env: {},
    };
  }

  return {
    // without --no-install, Bun installs a package that a bundle imports and the image lacks
    argv: ['bun', '--no-install', `/app/${guest.package}/${file}.js`],
    env: { HOME: '/home/nixie' },
  };
}
