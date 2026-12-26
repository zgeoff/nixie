import { z } from 'zod';
import { actThroughHost } from '../host/act-through-host.ts';
import type { HostActionCommand } from '../host/act-through-host.ts';
import { SCREEN_KIND } from '../start/constants.ts';
import { formatOperatorCode } from './format-operator-code.ts';

const issuedCode = z.object({ code: z.string(), expiresAtMs: z.int() });

// Prints a code that signs in a wall screen, or why there is none. Returns the exit code.
export async function runScreenCodeCommand(command: HostActionCommand): Promise<number> {
  const outcome = await actThroughHost(command, 'devices.issue-operator-code', {
    sessionKind: SCREEN_KIND,
  });

  if (outcome.kind === 'refused') {
    command.print(outcome.line);

    return 1;
  }

  command.print(formatOperatorCode(issuedCode.parse(outcome.value)));

  return 0;
}
