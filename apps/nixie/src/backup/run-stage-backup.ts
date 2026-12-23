import type { StageBackupAnswer } from '@heynixie/contract/host';
import { match } from 'ts-pattern';
import { HOST_STAGE_TIMEOUT_MS } from '../host/constants.ts';
import { runLongHostCall } from '../host/run-long-host-call.ts';
import type { LongHostAnswer } from '../host/run-long-host-call.ts';

export interface StageBackupCommand {
  readonly socketPath: string;
  readonly send: typeof fetch;
  readonly print: (line: string) => void;
}

// Asks the running nixie for a backup now, and prints what came of it. Returns the exit code.
export async function runStageBackup(command: StageBackupCommand): Promise<number> {
  const requested = await runLongHostCall({
    socketPath: command.socketPath,
    send: command.send,
    deadlineMs: HOST_STAGE_TIMEOUT_MS,
    call: (client, signal) => client.stageBackup({}, { signal }),
  });

  command.print(formatOutcome(requested, command.socketPath));

  return requested.kind === 'answered' && requested.answer.kind === 'staging' ? 0 : 1;
}

function formatOutcome(requested: LongHostAnswer<StageBackupAnswer>, socketPath: string): string {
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
      (cut) =>
        `refused cut-off: nixie stopped answering, and may have taken the ask: ${cut.detail}`,
    )
    .with(
      { kind: 'unfinished' },
      () => 'refused unfinished: nixie took the ask, and has not answered it yet',
    )
    .exhaustive();
}

function formatAnswer(answer: StageBackupAnswer): string {
  return match(answer)
    .returnType<string>()
    .with(
      { kind: 'staging' },
      () => 'nixie makes a backup now, and the backup job ships it when it next looks',
    )
    .with(
      { kind: 'asked' },
      () =>
        'refused asked: your rules ask before a backup, so nixie asks you in the web app; approve it there',
    )
    .with({ kind: 'refused' }, (refused) => `refused ${refused.reason}: ${refused.detail}`)
    .exhaustive();
}
