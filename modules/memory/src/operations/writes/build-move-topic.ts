import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { moveTopicInput } from '../../inputs/move-topic-input.ts';
import type { MoveTopicInput } from '../../inputs/move-topic-input.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { buildMovePlan } from '../../move/build-move-plan.ts';
import type { MovePlan } from '../../move/build-move-plan.ts';
import type { MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal } from '../written-output.ts';
import { buildChangeImpact, listChangeEffects } from './build-change-impact.ts';
import { writeNextVersion } from './write-next-version.ts';

const NAME = 'memory.move-topic';
const movedOutput = z.object({ kind: z.literal('moved'), active: z.int(), retired: z.int() });

// Files a topic, or items one by one, under another topic, in one transaction. No word of an item
// changes, so no thread is told and no pin is shown again.
export function buildMoveTopic(
  parts: MemoryParts,
): Operation<
  MemoryScope,
  MoveTopicInput,
  z.infer<typeof movedOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      'Files many memory items under another topic at once, and returns how many moved. Use it to rename a topic, to join two topics, or to gather items that belong together. To change one item, use memory_edit. A pinned item keeps its subject.',
    toolName: 'memory_move_topic',

    // A rule judges each topic as memory files it, whatever its case.
    input: moveTopicInput.overwrite((input) => spellTopics(input, parts.labels.listTopics())),
    output: movedOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(NAME),
    check: async (input, tx) => {
      const plan = await readMovePlan(tx, parts, input, tx.action);

      return plan.kind === 'refused' ? plan : undefined;
    },
    impact: async (input, tx) => {
      const rows = await readLabelRows(tx, parts.labels);

      const plan = buildMovePlan(rows, input);
      const moves = plan.kind === 'planned' ? plan.moves : [];
      const itemIDs = 'items' in input ? input.items : moves.map((move) => move.row.itemID);

      return buildChangeImpact(
        NAME,
        [...moves.map((move) => move.row.subject), input.to.subject],
        itemIDs.map((id) => ({ type: MEMORY_ITEM_TYPE, id })),
      );
    },
    describe: async (input, tx) => {
      const rows = await readLabelRows(tx, parts.labels);

      const plan = buildMovePlan(rows, input);
      const moves = plan.kind === 'planned' ? plan.moves : [];

      // The card shows these words, so a forget of an item has to find the card.
      await readMemoryItems(
        tx,
        parts.items,
        moves.map((move) => move.row.itemID),
      );

      return {
        sentence: `Move ${moves.length} memory ${moves.length === 1 ? 'item' : 'items'} to another topic`,
        fields: [
          ...('from' in input ? [{ label: 'From', value: input.from.topic }] : []),
          { label: 'To', value: plan.kind === 'planned' ? plan.topic : input.to.topic },
          { label: 'Items', value: moves.map((move) => move.row.gist).join('\n') },
        ],
      };
    },
    apply: async (tx, input) => {
      const plan = await readMovePlan(tx, parts, input, tx.action);

      if (plan.kind === 'refused') {
        return plan;
      }

      const isFromCard = tx.action.approvedBy !== null;
      const changedSeqs = isFromCard ? await readChangedSeqs(tx) : new Map<string, number>();

      // The user saw the topic as it was, so a fact that came in since stays where it is.
      const moves = plan.moves.filter(
        (move) => (changedSeqs.get(move.row.itemID) ?? 0) <= tx.action.startedSeq,
      );

      if (moves.length === 0) {
        return refuse({
          kind: 'empty-move',
          message: 'Every item of this move changed since you asked for it, so nothing moved.',
        });
      }

      const lookups = await readMemoryItems(
        tx,
        parts.items,
        moves.map((move) => move.row.itemID),
      );

      for (const [index, move] of moves.entries()) {
        const found = lookups[index];

        if (found?.kind !== 'found') {
          return refuse(
            pickItemRefusal(found ?? { kind: 'missing' }, move.row.version, parts.ownerName) ?? {
              kind: 'not-found',
              message: `Item ${move.row.shortID} is gone, so nothing moved.`,
            },
          );
        }

        const moved = await writeNextVersion(tx, parts, {
          found,
          next: { ...found.item.body, topic: move.toTopic, subject: input.to.subject },
          moveID: tx.action.id,
        });

        if (moved.kind === 'refused') {
          return refuse(moved.refusal);
        }

        await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: move.row.itemID });
      }

      const retired = moves.filter((move) => move.row.state === 'retired').length;

      return done({ kind: 'moved', active: moves.length - retired, retired } as const);
    },
  };
}

function spellTopics(input: MoveTopicInput, topics: readonly string[]): MoveTopicInput {
  const to = { ...input.to, topic: pickTopicSpelling(input.to.topic, topics) };

  return 'from' in input
    ? { from: { ...input.from, topic: pickTopicSpelling(input.from.topic, topics) }, to }
    : { items: input.items, to };
}

async function readMovePlan(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: MoveTopicInput,
  action: ActionOrigin,
): Promise<MovePlan> {
  const rows = await readLabelRows(tx, parts.labels);

  const plan = buildMovePlan(rows, input);

  if (plan.kind === 'refused') {
    return plan;
  }

  const refusal = await readOwnNotesRefusal(tx, parts, action, [
    ...plan.moves.map((move) => move.row.subject),
    input.to.subject,
  ]);

  return refusal === null ? plan : refuse(refusal);
}

// The place in the log of each item's last change.
async function readChangedSeqs(tx: ReadTx<MemoryScope>): Promise<ReadonlyMap<string, number>> {
  const rows = await tx.db
    .selectFrom('memory_item_changes')
    .select((eb) => ['item_id', eb.fn.max('seq').as('seq')])
    .groupBy('item_id')
    .execute();

  return new Map(rows.map((row) => [row.item_id, row.seq]));
}
