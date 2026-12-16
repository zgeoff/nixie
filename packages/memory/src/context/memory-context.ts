import type { CallResult } from '@heynixie/core';
import type { ContextInput, ContextOutput } from '../types.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';
import type { ContextBlock } from './collect-context-blocks.ts';

export interface MemoryContextPorts {
  // memory.context, called through the assistant's granted client so grants and policy apply
  readonly callContext: (input: ContextInput) => Promise<CallResult<ContextOutput>>;
}

// The model loop's per-turn context reader. A call that core did not run throws with core's reason,
// so the loop records the failure instead of a turn that silently lost its memory.
export function memoryContext(
  ports: MemoryContextPorts,
): (query: ContextInput, signal: AbortSignal) => Promise<readonly ContextBlock[]> {
  return async (query) => {
    const result = await ports.callContext({ threadID: query.threadID, text: query.text });

    if (result.kind !== 'done') {
      throw new Error(`memory context ended ${result.kind}: ${JSON.stringify(result)}`);
    }

    return collectContextBlocks(result.value);
  };
}
