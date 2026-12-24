import type { WriteTx } from '@heynixie/kernel';
import type { Changed } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { Step } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { readChangeBlocks } from './read-change-blocks.ts';
import { readHasErased } from './read-current-blocks.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { toLaterBlock } from './to-later-block.ts';
import type { Moved, ReadBlock, StepRun } from './types.ts';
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
    // What a source gave may repeat a change that was forgotten meanwhile.
    const hasErased = await readHasErased(tx, threadID, ended);

    const current = hasErased ? [] : await readUnforgotten(tx, blocks);

    await writeContext(tx, {
      threadID,
      turnID: change.turnID,
      zone: run.runtime.timeZone,
      afterRequestID: change.requestID,
      repeated: ended.flatMap((record) => collectRepeated(record)),
      blocks: current
        .map((read) => read.block)
        .filter((block) => block.isStatus !== true)
        .map((block) => toLaterBlock(block)),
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

async function readUnforgotten(
  tx: WriteTx<LoopScope>,
  blocks: readonly ReadBlock[],
): Promise<readonly ReadBlock[]> {
  const current: ReadBlock[] = [];

  for (const read of blocks) {
    const hasForgotten = await readHasForgotten(tx, read.block.sources, read.startSeq);

    if (!hasForgotten) {
      current.push(read);
    }
  }

  return current;
}

// What the words of a change came from, which a source may quote back.
function collectRepeated(record: LoopRecord) {
  if (record.kind !== 'tool-use-ended') {
    return [];
  }

  return [
    ...record.sources.map((target) => ({ role: 'copies', target })),
    ...(record.actionID === undefined
      ? []
      : [{ role: 'quotes', target: { type: 'kernel.action', id: record.actionID } }]),
  ];
}
