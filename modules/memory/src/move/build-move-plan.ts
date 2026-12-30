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

// A move takes only the caller's own items, and takes the new topic's spelling from every row within
// its reach. A topic's sub-topics follow it, and an item already under the target stays out.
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
    // It leaves out the sub-topic, which is the item's own words, because it outlives a forget of the
    // item.
    return refusePlan(
      'topic-too-long',
      `With its sub-topic, item ${long.row.shortID} would take a topic that is ${countCodePoints(long.toTopic) - MAX_TOPIC_LENGTH} characters over the limit of ${MAX_TOPIC_LENGTH}.`,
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
      (row) => row.isOwn && row.subject === from.subject && isUnderTopic(row.topic, from.topic),
    );

    return matched.length === 0
      ? refusePlan('empty-move', `No item has the topic ${from.topic} under ${from.subject}.`)
      : { kind: 'chosen', rows: matched };
  }

  const byID = new Map(rows.map((row) => [row.itemID, row]));

  const itemIDs: readonly string[] = [...new Set(input.items)];
  const missing = itemIDs.find((itemID) => !byID.has(itemID));

  if (missing !== undefined) {
    return refusePlan(
      'not-found',
      `No memory item to move has the ID ${missing}. Find it with memory_recall.`,
    );
  }

  const chosen = itemIDs.flatMap((itemID) => byID.get(itemID) ?? []);
  const other = chosen.find((row) => !row.isOwn);

  return other === undefined
    ? { kind: 'chosen', rows: chosen }
    : refusePlan(
        'not-own',
        `Another agent made item ${other.shortID}, so only that agent can move it. Nothing moved.`,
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
