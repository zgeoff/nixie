import type { LoopRecord } from '../state/types.ts';

export type MessageInput = Extract<LoopRecord, { readonly kind: 'input'; readonly wake: false }>;

// The turn's inputs that lost their words, apart from one whose message the turn has kept again.
export function collectLostInputs(turn: readonly LoopRecord[]): readonly MessageInput[] {
  const inputs = turn.flatMap((record) =>
    record.kind === 'input' && !record.wake ? [record] : [],
  );

  const held = new Set(inputs.flatMap((input) => (input.erased ? [] : [input.messageID])));
  const lost = new Map<string, MessageInput>();

  for (const input of inputs) {
    if (input.erased && !held.has(input.messageID)) {
      lost.set(input.messageID, input);
    }
  }

  return [...lost.values()];
}
