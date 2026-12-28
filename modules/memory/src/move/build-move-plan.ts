import { MAX_TOPIC_LENGTH } from '../constants.ts';
import type { MoveTopicInput } from '../inputs/move-topic-input.ts';
import { pickInvisibleRefusal } from '../items/pick-invisible-refusal.ts';
import { pickTopicSpelling } from '../items/pick-topic-spelling.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
import { isUnderTopic } from '../topics/is-under-topic.ts';
import type { MemoryRefusal } from '../types.ts';
import { countCodePoints } from '../utils/count-code-points.ts';

interface ItemMove {
  readonly row: LabelRow;
  readonly toTopic: string;
}

export type MovePlan =
  | { readonly kind: 'planned'; readonly topic: string; readonly moves: readonly ItemMove[] }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

// Which items a move files where. A whole-topic move rewrites the part of each topic that matches
// from, so people/friends follows people to its new name. An item already under the target stays out
// of the move, and a move with none left is refused.
export function buildMovePlan(rows: readonly LabelRow[], input: MoveTopicInput): MovePlan {
  const from = input.from;
  const to = input.to;

  const topic = pickTopicSpelling(
    to.topic,
    rows.map((row) => row.topic),
  );

  const invisible = pickInvisibleRefusal([{ name: 'the new topic', text: topic }]);

  if (invisible !== null) {
    return { kind: 'refused', refusal: invisible };
  }

  const chosen = pickMovedRows(rows, input);

  if (chosen.kind === 'refused') {
    return chosen;
  }

  const moves = chosen.rows
    .map((row) => ({
      row,
      toTopic: from === undefined ? topic : topic + getSubTopicSuffix(row.topic, from.topic),
    }))
    .filter(
      (move) =>
        move.row.subject !== to.subject ||
        move.toTopic.toLowerCase() !== move.row.topic.toLowerCase(),
    );

  if (moves.length === 0) {
    return refusePlan('same-topic', `Every item is already under ${to.subject}, ${topic}.`);
  }

  const long = moves.find((move) => countCodePoints(move.toTopic) > MAX_TOPIC_LENGTH);

  if (long !== undefined) {
    // It leaves out the sub-topic, which is the item's own words, because this refusal stays in the
    // log after the item is forgotten.
    return refusePlan(
      'topic-too-long',
      `With its sub-topic, item ${long.row.shortID} would take a topic that is ${countCodePoints(long.toTopic) - MAX_TOPIC_LENGTH} characters over the limit of ${MAX_TOPIC_LENGTH}.`,
    );
  }

  const pinned = moves.find((move) => move.row.isPinned && move.row.subject !== to.subject);

  if (pinned !== undefined) {
    return refusePlan(
      'pinned-subject-move',
      `Item ${pinned.row.shortID} is pinned, so its subject can't change. Unpin it first.`,
    );
  }

  return { kind: 'planned', topic, moves };
}

type Chosen =
  | { readonly kind: 'chosen'; readonly rows: readonly LabelRow[] }
  | Extract<MovePlan, { kind: 'refused' }>;

function pickMovedRows(rows: readonly LabelRow[], input: MoveTopicInput): Chosen {
  const from = input.from;

  if (from !== undefined) {
    const matched = rows.filter(
      (row) => row.subject === from.subject && isUnderTopic(row.topic, from.topic),
    );

    return matched.length === 0
      ? refusePlan('empty-move', `No item has the topic ${from.topic} under ${from.subject}.`)
      : { kind: 'chosen', rows: matched };
  }

  const byID = new Map(rows.map((row) => [row.itemID, row]));

  const itemIDs: readonly string[] = [...new Set(input.items)];
  const missing = itemIDs.find((itemID) => !byID.has(itemID));

  return missing === undefined
    ? { kind: 'chosen', rows: itemIDs.flatMap((itemID) => byID.get(itemID) ?? []) }
    : refusePlan(
        'not-found',
        `No memory item to move has the ID ${missing}. Find it with memory_recall.`,
      );
}

function refusePlan(
  kind: MemoryRefusal['kind'],
  message: string,
): Extract<MovePlan, { kind: 'refused' }> {
  return { kind: 'refused', refusal: { kind, message } };
}

// The sub-topics that follow the matched part, as the item spells them. A letter can change length in
// lower case, so the topic is cut at a slash and never at a length.
function getSubTopicSuffix(held: string, prefix: string): string {
  const rest = held.split('/').slice(prefix.split('/').length);

  return rest.length === 0 ? '' : `/${rest.join('/')}`;
}
