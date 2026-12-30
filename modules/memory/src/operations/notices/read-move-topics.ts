import type { ReadTx } from '@heynixie/kernel';
import { MAX_MOVES_READ } from '../../constants.ts';
import { moveTopicInput } from '../../inputs/move-topic-input.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import type { MemoryScope } from '../../types.ts';

export interface MoveTopics {
  // null for a move of single items
  readonly from: string | null;
  readonly to: string;
}

// What each of these moves named, by its action, from the action's own record. topics are the ones
// that the caller's items have, which give the new topic its spelling.
export async function readMoveTopics(
  tx: ReadTx<MemoryScope>,
  topics: readonly string[],
  moveIDs: readonly string[],
): Promise<ReadonlyMap<string, MoveTopics>> {
  const actions = await readMoveActions(tx, moveIDs);

  return new Map(
    actions.flatMap((action): (readonly [string, MoveTopics])[] => {
      const input = action.input.kind === 'present' ? action.input.value : null;
      const parsed = moveTopicInput.safeParse(input);

      return parsed.success
        ? [
            [
              action.id,
              {
                from: parsed.data.from?.topic ?? null,
                to: pickTopicSpelling(parsed.data.to.topic, topics),
              },
            ],
          ]
        : [];
    }),
  );
}

type MoveActions = Awaited<ReturnType<ReadTx<MemoryScope>['readOwnActions']>>;

// The kernel reads the newest moves of every thread, so this reads further back until it holds each
// one asked for, no older one is left, or it reached the bound. A move past the bound names no topic.
async function readMoveActions(
  tx: ReadTx<MemoryScope>,
  moveIDs: readonly string[],
  limit = moveIDs.length,
): Promise<MoveActions> {
  if (limit === 0) {
    return [];
  }

  const actions = await tx.readOwnActions('memory.move-topic', { limit });

  const read = new Set<string>(actions.map((action) => action.id));

  const isWhole = actions.length < limit || moveIDs.every((moveID) => read.has(moveID));

  return isWhole || limit >= MAX_MOVES_READ
    ? actions
    : readMoveActions(tx, moveIDs, Math.min(limit * 2, MAX_MOVES_READ));
}
