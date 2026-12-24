import type { ReadTx } from '@heynixie/kernel';
import type { ContextBlock } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import type { TurnContext } from './types.ts';

const FORGOTTEN_BLOCKS: readonly ContextBlock[] = [
  {
    title: 'Context that was left out',
    text: 'Part of your context was left out, because something it quotes was forgotten.',
    sources: [],
  },
];

// What a context read gave, in the transaction that keeps it, with one block that quotes something
// forgotten since left out, which the model is told. null once a message it was read for was forgotten,
// since a block may repeat it: the next step rebuilds the transcript without it, then reads context again.
export async function readCurrentBlocks(
  tx: ReadTx<LoopScope>,
  threadID: string,
  context: TurnContext,
): Promise<readonly ContextBlock[] | null> {
  const hasErased = await readHasErased(tx, threadID, context.inputs);

  if (hasErased) {
    return null;
  }

  const current: ContextBlock[] = [];

  for (const read of context.blocks) {
    const block = read.block;

    const hasForgotten = await readHasForgotten(tx, block.sources, read.startSeq);

    const shown = hasForgotten ? FORGOTTEN_BLOCKS : [block];

    current.push(...shown);
  }

  return current;
}

// Whether any of the records was erased since it was read.
export async function readHasErased(
  tx: ReadTx<LoopScope>,
  threadID: string,
  inputs: readonly LoopRecord[],
): Promise<boolean> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .select('event_id')
    .where('thread_id', '=', threadID)
    .where('erased', '=', 1)
    .execute();

  const erased = new Set(rows.map((row) => row.event_id));

  return inputs.some((input) => erased.has(input.eventID));
}
