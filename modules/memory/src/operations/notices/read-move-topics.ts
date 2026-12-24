import type { ReadTx } from '@heynixie/kernel';
import { MAX_NOTICE_LIMIT } from '../../constants.ts';
import { moveTopicInput } from '../../inputs/move-topic-input.ts';
import type { MemoryScope } from '../../types.ts';

export interface MoveTopics {
  // null for a move of single items
  readonly from: string | null;
  readonly to: string;
}

// What each of the newest moves named, by its action, from the action's own record. A forget of an
// item that moved takes that record's words, and the notice then names no topic.
export async function readMoveTopics(
  tx: ReadTx<MemoryScope>,
): Promise<ReadonlyMap<string, MoveTopics>> {
  const actions = await tx.readOwnActions('memory.move-topic', { limit: MAX_NOTICE_LIMIT });

  return new Map(
    actions.flatMap((action): (readonly [string, MoveTopics])[] => {
      const input = action.input.kind === 'present' ? action.input.value : null;
      const parsed = moveTopicInput.safeParse(input);

      return parsed.success
        ? [
            [
              action.id,
              {
                from: 'from' in parsed.data ? parsed.data.from.topic : null,
                to: parsed.data.to.topic,
              },
            ],
          ]
        : [];
    }),
  );
}
