import type { Changed } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { Step } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { readChangeBlocks } from './read-change-blocks.ts';
import { toLaterBlock } from './to-later-block.ts';
import type { Moved, StepRun } from './types.ts';
import { writeContext } from './write-context.ts';

type ChangeContext = Extract<Step, { readonly kind: 'change-context' }>;

// Asks the context sources what goes with what an answer's tools just changed, before the next request.
// The record stays even when they gave nothing, so a restart doesn't ask again.
export async function runChangeContext(run: StepRun, change: ChangeContext): Promise<Moved> {
  const threadID = run.thread.threadID;
  const ended = collectChangedUses(run.records, change.requestID);

  const changed = await readChanged(run, ended);

  const blocks = changed.length === 0 ? [] : await readChangeBlocks(run, change.turnID, changed);

  // The user interrupted the turn, which the next step ends.
  if (blocks === null) {
    return 'continue';
  }

  await run.ctx.write(async (tx) => {
    await writeContext(tx, {
      threadID,
      turnID: change.turnID,
      zone: run.runtime.timeZone,
      afterRequestID: change.requestID,
      quotes: ended.flatMap((record) =>
        record.kind === 'tool-use-ended' && record.actionID !== undefined
          ? [{ type: 'kernel.action', id: record.actionID }]
          : [],
      ),
      blocks: blocks.filter((block) => block.isStatus !== true).map((block) => toLaterBlock(block)),
    });
  });

  return 'continue';
}

function collectChangedUses(
  records: readonly LoopRecord[],
  requestID: string,
): readonly LoopRecord[] {
  const index = records.findLastIndex(
    (record) => record.kind === 'message' && record.requestID === requestID,
  );

  return records
    .slice(index + 1)
    .filter((record) => record.kind === 'tool-use-ended' && record.hasChanged && !record.erased);
}

async function readChanged(
  run: StepRun,
  ended: readonly LoopRecord[],
): Promise<readonly Changed[]> {
  const opened = await run.ctx.read((tx) => tx.readPayloads(ended.map((record) => record.eventID)));

  return ended.flatMap(
    (record) => pickWords(LOOP_KINDS.toolUseEnded, opened.get(record.eventID))?.changed ?? [],
  );
}
