import type { OpenTurn } from './pick-step.ts';
import type { StepRun } from './types.ts';
import { readIsRestoreUntold, writeNews } from './write-news.ts';

// Tells a turn that a restore cut of the restore, before its next request. Returns whether it did: a
// model that has heard of the restore hears nothing twice.
export async function runRestoreNews(run: StepRun, turn: OpenTurn): Promise<boolean> {
  const openedAtMs = turn.records.find((record) => record.kind === 'input')?.atMs;

  if (openedAtMs === undefined) {
    return false;
  }

  const isUntold = await run.ctx.read((tx) => readIsRestoreUntold(tx, run, openedAtMs));

  if (!isUntold) {
    return false;
  }

  const definitions = await run.readDefinitions();

  await run.ctx.write(async (tx) => {
    const audience = await run.thread.readAudience?.(tx.wired);

    await writeNews(
      tx,
      run,
      { turnID: turn.turnID, messages: [], unread: [], audience, cutOpenedAtMs: openedAtMs },
      definitions,
    );
  });

  return true;
}
