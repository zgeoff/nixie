import type { ReadTx } from '@heynixie/kernel';
import { MAX_MOVES_READ } from '../../constants.ts';
import { moveTopicInput } from '../../inputs/move-topic-input.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import type { MemoryLabels } from '../../state/create-memory-labels.ts';
import type { MemoryScope } from '../../types.ts';

export interface MoveTopics {
  // null for a move of single items
  readonly from: string | null;
  readonly to: string;
}

// What each of these moves named, by its action, from the action's own record. A forget of an item
// that moved takes that record's words, and the notice then names no topic.
export async function readMoveTopics(
  tx: ReadTx<MemoryScope>,
  labels: MemoryLabels,
  moveIDs: readonly string[],
): Promise<ReadonlyMap<string, MoveTopics>> {
  const actions = await readMoveActions(tx, moveIDs);

  const topics = labels.listTopics();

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
