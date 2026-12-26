import { resolve } from 'node:path';
import type { ExportAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';

export interface ExportCommand {
  // The file the operator named, which may be relative to where the command runs.
  readonly to: string;
  readonly socketPath: string;
  readonly print: (line: string) => void;

  // Asks the nixie that runs beside the socket to write the file, by its absolute path.
  readonly requestExport: (path: string) => Promise<LongHostAnswer<ExportAnswer>>;
}

// Asks the running nixie to export the whole log to a new file, and prints what came of it. It never
// opens the store itself, because only a started nixie has rules to judge the export by. Returns the
// exit code.
export async function runExport(command: ExportCommand): Promise<number> {
  const path = resolve(command.to);

  const requested = await command.requestExport(path);

  for (const line of formatOutcome(requested, path, command.socketPath)) {
    command.print(line);
  }

  return requested.kind === 'answered' && requested.answer.kind === 'written' ? 0 : 1;
}

function formatOutcome(
  requested: LongHostAnswer<ExportAnswer>,
  path: string,
  socketPath: string,
): readonly string[] {
  return match(requested)
    .returnType<readonly string[]>()
    .with({ kind: 'answered' }, (answered) => formatAnswer(answered.answer, path))
    .with({ kind: 'not-running' }, () => [
      `refused not-running: no nixie answers at ${socketPath}; run nixie start first`,
    ])
    .with({ kind: 'failed' }, (failed) => [`refused failed: nixie answered ${failed.detail}`])
    .with({ kind: 'cut-off' }, (cut) => [
      `refused cut-off: nixie stopped answering before the export ended: ${cut.detail}. Check ${path} before you retry`,
    ])
    .with({ kind: 'unfinished' }, () => [
      `refused unfinished: nixie took the export on, and still runs it; ${path} is the whole export once it exists, so look for it later`,
    ])
    .exhaustive();
}

function formatAnswer(answer: ExportAnswer, path: string): readonly string[] {
  return match(answer)
    .returnType<readonly string[]>()
    .with({ kind: 'written' }, (written) => [
      `nixie wrote ${String(written.events)} events to ${path}, with each text decrypted.`,
      `${String(written.gaps)} texts are gaps, because their keys are gone or their events are damaged.`,
      `${String(written.withheld)} texts are left out, because they hold a secret or may hold one.`,
      'The file holds your whole log in clear text and is readable by its owner only.',
    ])
    .with({ kind: 'asked' }, () => [
      `refused asked: your rules ask before an export, so nixie asks you in the web app; approve it there, and nixie writes ${path}`,
    ])
    .with({ kind: 'refused' }, (refused) => [`refused ${refused.reason}: ${refused.detail}`])
    .exhaustive();
}
