import type { HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { pickActionOutcome } from './pick-action-outcome.ts';

export interface ActionCommand {
  readonly socketPath: string;
  readonly requestAction: () => Promise<LongHostAnswer<HostActionAnswer>>;
  readonly print: (line: string) => void;
}

// Asks the running nixie to act, and prints what came of it: the operation's own answer as one JSON
// line, or a refusal. Returns the exit code.
export async function runActionCommand(command: ActionCommand): Promise<number> {
  const requested = await command.requestAction();

  const outcome = pickActionOutcome(requested, command.socketPath);

  if (outcome.kind === 'refused') {
    command.print(outcome.line);

    return 1;
  }

  command.print(JSON.stringify(outcome.value ?? { kind: 'done' }));

  return 0;
}
