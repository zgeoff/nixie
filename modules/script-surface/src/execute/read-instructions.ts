import type { InstructionGate, ToolOutcome, ToolUse } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';

export interface NamedOperation {
  readonly operation: string;

  // As the script writes it.
  readonly name: string;
}

// The instructions that the model has yet to read for what its script calls, as what the tool use comes
// to in place of a script, or null when it has read them all.
export async function readInstructions(
  gate: InstructionGate,
  use: ToolUse,
  named: readonly NamedOperation[],
): Promise<ToolOutcome | null> {
  const texts: string[] = [];
  const sources: SubjectRef[] = [];
  const shownItems: string[] = [];

  for (const one of named) {
    // One text may cover several operations, so what the first brings counts for the next.
    const decision = await gate(
      {
        threadID: use.threadID,
        operation: one.operation,
        name: one.name,
        seen: use.seen,
        seenItems: [...use.seenItems, ...shownItems],
      },
      use.signal,
    );

    if (decision.kind === 'stop') {
      texts.push(decision.text);
      sources.push(...decision.sources);
      shownItems.push(...decision.shownItems);
    }
  }

  return texts.length === 0
    ? null
    : {
        kind: 'gated',
        text: ['Nothing of this script ran. Read this, then send it again.', ...texts].join('\n\n'),
        isError: true,
        sources,
        isPrivate: false,
        ...(shownItems.length === 0 ? {} : { shownItems }),
      };
}
