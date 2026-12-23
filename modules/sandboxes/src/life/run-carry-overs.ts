import type { SandboxRow } from '../types.ts';
import type { CarryOverRound, PersistentLife } from './make-persistent-sandboxes.ts';
import type { SandboxLife } from './types.ts';

interface NotedLife {
  readonly notes: Pick<SandboxLife['notes'], 'readRows'>;
}

// Moves the files of each sandbox on an older image. The keys of one kind take turns, because each
// move holds two sandboxes awake. The kinds go side by side, so one feature's copy that never ends
// holds up no other feature. waits means that one still waits for the host to take its new image.
export async function runCarryOvers(
  life: NotedLife,
  persistent: ReadonlyMap<string, Pick<PersistentLife, 'runCarryOver'>>,
  closing: AbortSignal,
): Promise<CarryOverRound> {
  const rows = await life.notes.readRows();

  const rounds = await Promise.all(
    [...persistent].map(([name, kind]) =>
      runKind(
        kind,
        rows.filter((row) => row.kind === name),
        closing,
      ),
    ),
  );

  return rounds.includes('waits') ? 'waits' : 'settled';
}

async function runKind(
  kind: Pick<PersistentLife, 'runCarryOver'>,
  rows: readonly SandboxRow[],
  closing: AbortSignal,
): Promise<CarryOverRound> {
  let round: CarryOverRound = 'settled';

  for (const row of rows) {
    if (closing.aborted) {
      break;
    }

    if (row.key !== null && row.state === 'ready') {
      const ended = await kind.runCarryOver(row.key, closing);

      round = ended === 'waits' ? ended : round;
    }
  }

  return round;
}
