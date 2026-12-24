import { readCurrentBlocks } from './read-current-blocks.ts';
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
    const blocks = await readCurrentBlocks(tx, threadID, context);

    if (blocks !== null) {
      await writeContext(tx, {
        zone: run.runtime.timeZone,
        threadID,
        turnID,
        repeated: context.repeated,
        blocks: blocks
          .filter((block) => block.isStatus !== true)
          .map((block) => toLaterBlock(block)),
      });
    }
  });

  return 'continue';
}
