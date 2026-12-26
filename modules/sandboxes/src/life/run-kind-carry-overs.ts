import type { CarryOverRound, PersistentLife } from './make-persistent-sandboxes.ts';
import type { SandboxLife } from './types.ts';

interface NotedLife {
  readonly notes: Pick<SandboxLife['notes'], 'readRows'>;
}

// Moves the files of each sandbox of one kind that is on an older image. They take turns, because
// each move holds two sandboxes awake. waits means that one still waits for the host to take its new
// image.
export async function runKindCarryOvers(
  life: NotedLife,
  name: string,
  kind: Pick<PersistentLife, 'runCarryOver'>,
  closing: AbortSignal,
): Promise<CarryOverRound> {
  const rows = await life.notes.readRows();

  let round: CarryOverRound = 'settled';

  for (const row of rows) {
    if (closing.aborted) {
      break;
    }

    if (row.kind === name && row.key !== null && row.state === 'ready') {
      const ended = await kind.runCarryOver(row.key, closing);

      round = ended === 'waits' ? ended : round;
    }
  }

  return round;
}
