import type { CarryOverRound, PersistentLife } from './make-persistent-sandboxes.ts';
import type { SandboxLife } from './types.ts';

// Moves the files of each sandbox on an older image, one after another, because each move holds two
// sandboxes awake. waits means that one still waits for the host to take its new image.
export async function runCarryOvers(
  life: Pick<SandboxLife, 'notes'>,
  persistent: ReadonlyMap<string, Pick<PersistentLife, 'runCarryOver'>>,
  closing: AbortSignal,
): Promise<CarryOverRound> {
  const rows = await life.notes.readRows();

  let round: CarryOverRound = 'settled';

  for (const row of rows) {
    const kind = persistent.get(row.kind);

    if (closing.aborted) {
      break;
    }

    if (kind !== undefined && row.key !== null && row.state === 'ready') {
      const ended = await kind.runCarryOver(row.key, closing);

      round = ended === 'waits' ? ended : round;
    }
  }

  return round;
}
