import type { HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';
import { escapeControls } from './escape-controls.ts';

export interface ActionCommand {
  readonly socketPath: string;
  readonly requestAction: () => Promise<LongHostAnswer<HostActionAnswer>>;
  readonly print: (line: string) => void;
}

// Asks the running nixie to act, and prints what came of it: the operation's own answer as one JSON
// line, or why there is none. Returns the exit code, which is 0 only for an answer.
export async function runActionCommand(command: ActionCommand): Promise<number> {
  const requested = await command.requestAction();

  // an answer may hold text from outside, such as the name of a place
  command.print(escapeControls(formatOutcome(requested, command.socketPath)));

  return requested.kind === 'answered' && requested.answer.kind === 'done' ? 0 : 1;
}

function formatOutcome(requested: LongHostAnswer<HostActionAnswer>, socketPath: string): string {
  return match(requested)
    .returnType<string>()
    .with({ kind: 'answered' }, (answered) => formatAnswer(answered.answer))
    .with(
      { kind: 'not-running' },
      () => `refused not-running: no nixie answers at ${socketPath}; run nixie start first`,
    )
    .with({ kind: 'failed' }, (failed) => `refused failed: nixie answered ${failed.detail}`)
    .with(
      { kind: 'cut-off' },
      (cut) => `refused cut-off: nixie stopped answering, and may have done it: ${cut.detail}`,
    )
    .with(
      { kind: 'unfinished' },
      () => 'refused unfinished: nixie took the command, and has not answered it yet',
    )
    .exhaustive();
}

function formatAnswer(answer: HostActionAnswer): string {
  return match(answer)
    .returnType<string>()
    .with({ kind: 'done' }, (done) => JSON.stringify(done.value ?? { kind: 'done' }))
    .with(
      { kind: 'asked' },
      () => 'refused asked: your rules ask before this, so nixie asks you in the web app',
    )
    .with({ kind: 'refused' }, (refused) => `refused: ${refused.detail}`)
    .with({ kind: 'unfinished' }, (unfinished) => `unfinished: ${unfinished.detail}`)
    .exhaustive();
}
