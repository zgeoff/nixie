import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';
import type { HOST_ACTIONS } from '../start/constants.ts';

export interface HostActionCommand {
  readonly socketPath: string;
  readonly print: (line: string) => void;

  // Asks the nixie that runs beside the socket to act as the host.
  readonly requestAction: (action: HostAction) => Promise<LongHostAnswer<HostActionAnswer>>;
}

export type HostOutcome =
  | { readonly kind: 'done'; readonly value: unknown }
  | { readonly kind: 'refused'; readonly reason: string; readonly line: string };

type HostOperation = (typeof HOST_ACTIONS)[number];

// Has the running nixie act for a command, and says in one line why it did not.
export async function actThroughHost(
  command: Pick<HostActionCommand, 'socketPath' | 'requestAction'>,
  operation: HostOperation,
  input: HostAction['input'],
): Promise<HostOutcome> {
  const requested = await command.requestAction({ operation, input });

  return match(requested)
    .returnType<HostOutcome>()
    .with({ kind: 'answered', answer: { kind: 'done' } }, (answered) => ({
      kind: 'done',
      value: answered.answer.value,
    }))
    .with({ kind: 'answered', answer: { kind: 'asked' } }, () =>
      refuseCommand('asked', 'your rules ask before this, so answer the card in the browser'),
    )
    .with({ kind: 'answered', answer: { kind: 'refused' } }, (answered) =>
      refuseCommand(answered.answer.reason, answered.answer.detail),
    )
    .with({ kind: 'answered', answer: { kind: 'unfinished' } }, (answered) =>
      refuseCommand('unfinished', answered.answer.detail),
    )
    .with({ kind: 'not-running' }, () =>
      refuseCommand(
        'not-running',
        `no nixie answers at ${command.socketPath}; run nixie start first`,
      ),
    )
    .with({ kind: 'failed' }, (failed) =>
      refuseCommand('failed', `nixie answered ${failed.detail}`),
    )
    .with({ kind: 'cut-off' }, (cut) =>
      refuseCommand(
        'cut-off',
        `nixie stopped answering, and may have acted already: ${cut.detail}`,
      ),
    )
    .with({ kind: 'unfinished' }, () =>
      refuseCommand('unfinished', 'nixie took this on, and still works on it'),
    )
    .exhaustive();
}

export function refuseCommand(
  reason: string,
  detail: string,
): Extract<HostOutcome, { kind: 'refused' }> {
  return { kind: 'refused', reason, line: `refused ${reason}: ${detail}` };
}
