import type { SubjectRef } from '@heynixie/kernel';
import type { InstructionGate, ToolOutcome, ToolUse } from '../../types.ts';
import type { NamedOperation } from '../types.ts';
import { buildGatedOutcome } from './build-gated-outcome.ts';

interface GatedOperation extends NamedOperation {
  // The name of the operation's own tool, which its instructions are written against.
  readonly toolName: string;
}

// What a use of these operations comes to while the model has instructions yet to read, or null when it
// has read them all.
export async function readInstructions(
  gate: InstructionGate | undefined,
  use: ToolUse,
  named: readonly GatedOperation[],
): Promise<ToolOutcome | null> {
  const texts: string[] = [];
  const sources: SubjectRef[] = [];
  const shownItems: string[] = [];

  for (const one of gate === undefined ? [] : named) {
    // One text may cover several operations, so what the first brings counts for the next.
    const decision = await gate?.(
      {
        threadID: use.threadID,
        operation: one.operation,
        name: one.name,
        toolName: one.toolName,
        seen: use.seen,
        seenItems: [...use.seenItems, ...shownItems],
      },
      use.signal,
    );

    if (decision?.kind === 'stop') {
      texts.push(decision.text);
      sources.push(...decision.sources);
      shownItems.push(...decision.shownItems);
    }
  }

  return texts.length === 0
    ? null
    : buildGatedOutcome({ text: texts.join('\n\n'), sources, shownItems });
}
