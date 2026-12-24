import type { PlaceAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';

export interface PlaceCommandRun {
  readonly socketPath: string;
  readonly requestPlaces: () => Promise<LongHostAnswer<PlaceAnswer>>;
  readonly print: (line: string) => void;
}

// Asks the running nixie, and prints what came of it as one line of JSON. Returns the exit code.
export async function runPlaceCommand(run: PlaceCommandRun): Promise<number> {
  const requested = await run.requestPlaces();

  const answer = toAnswer(requested, run.socketPath);

  run.print(JSON.stringify(answer));

  return answer.kind === 'asked' || answer.kind === 'refused' ? 1 : 0;
}

function toAnswer(requested: LongHostAnswer<PlaceAnswer>, socketPath: string): PlaceAnswer {
  return match(requested)
    .returnType<PlaceAnswer>()
    .with({ kind: 'answered' }, (answered) => answered.answer)
    .with({ kind: 'not-running' }, () => ({
      kind: 'refused',
      reason: 'not-running',
      detail: `no nixie answers at ${socketPath}; run nixie start first`,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: `nixie answered ${failed.detail}`,
    }))
    .with({ kind: 'cut-off' }, (cut) => ({
      kind: 'refused',
      reason: 'cut-off',
      detail: `nixie stopped answering, and may have made the change: ${cut.detail}`,
    }))
    .with({ kind: 'unfinished' }, () => ({
      kind: 'refused',
      reason: 'unfinished',
      detail: 'nixie took the command, and has not answered it yet',
    }))
    .exhaustive();
}
