import type { ContextBlock } from '../../types.ts';

// A block that opens a transcript shows as any other once the transcript is open.
export function toLaterBlock(block: ContextBlock): ContextBlock {
  const { opensAs: _, ...later } = block;

  return later;
}
