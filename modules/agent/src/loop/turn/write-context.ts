import type { JsonObject, SubjectRef, WriteTx } from '@heynixie/kernel';
import type { ContextBlock } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';

export interface KeptContext {
  readonly threadID: string;
  readonly turnID: string;
  readonly zone: string;
  readonly blocks: readonly ContextBlock[];

  // For what the sources gave after a change: the request whose answer's tools made it.
  readonly afterRequestID?: string;

  // Automatic expiry of a tool result also expires blocks quoting its change.
  readonly quotes: readonly SubjectRef[];
}

// Keeps the blocks a turn was given. The shown items commit with the blocks they describe, so a source never
// counts an item as given that the record lost, and a forget that erases the record drops its shown items.
export async function writeContext(tx: WriteTx<LoopScope>, kept: KeptContext): Promise<void> {
  const blocks = kept.blocks;
  const sources = blocks.flatMap((block) => block.sources);
  const shownItems = blocks.flatMap((block) => block.shownItems ?? []);

  await appendLoopEvent(tx, kept.threadID, LOOP_KINDS.context, {
    references:
      blocks.length === 0 ? [] : kept.quotes.map((target) => ({ role: 'quotes', target })),
    clear: {
      turnID: kept.turnID,
      zone: kept.zone,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      shownItems,
      ...(kept.afterRequestID === undefined ? {} : { afterRequestID: kept.afterRequestID }),
    },
    payload: {
      blocks: blocks.map((block) => toKeptBlock(block)),
    },
  });
}

function toKeptBlock(block: ContextBlock): JsonObject {
  const kept = { title: block.title, text: block.text };

  return block.opensAs === undefined ? kept : { ...kept, opensAs: block.opensAs };
}
