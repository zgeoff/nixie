import { readTurnContext } from './read-turn-context.ts';
import { toLaterBlock } from './to-later-block.ts';
import type { Moved, StepRun } from './types.ts';
import { writeContext } from './write-context.ts';

// Gives the turn's new messages their context.
export async function runContextRead(run: StepRun, turnID: string): Promise<Moved> {
  const threadID = run.thread.threadID;

  const context = await readTurnContext(run, turnID, null);

  if (context === null) {
    return 'continue';
  }

  await run.ctx.write(async (tx) => {
    await writeContext(tx, {
      zone: run.runtime.timeZone,
      threadID,
      turnID,
      quotes: context.quotes,
      blocks: context.blocks
        .filter((block) => block.isStatus !== true)
        .map((block) => toLaterBlock(block)),
    });
  });

  return 'continue';
}
