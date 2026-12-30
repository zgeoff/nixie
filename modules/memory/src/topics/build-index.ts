import { FOLDED_GISTS } from '../constants.ts';
import { countTokens } from '../items/count-tokens.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
import { toItemID } from '../items/to-item-id.ts';
import type { IndexSettings } from '../types.ts';
import { collectTopicRows } from './collect-topic-rows.ts';
import type { TopicGist, TopicRow } from './collect-topic-rows.ts';
import type { IndexLeftOut } from './index-left-out-output.ts';
import type { IndexTopic } from './index-topic-output.ts';
import { pickShrink } from './pick-shrink.ts';
import type { RowState } from './pick-shrink.ts';
import { renderIndex } from './render-index.ts';

export interface MemoryIndex {
  readonly topics: readonly IndexTopic[];
  readonly leftOut: IndexLeftOut;
}

export interface IndexOptions extends Pick<IndexSettings, 'tokens' | 'openTopicItems'> {
  readonly ownerName: string;
}

// The topics that fit the room for the index. It folds and drops topics one at a time, and measures
// the words the assistant would read.
export function buildIndex(rows: readonly LabelRow[], options: IndexOptions): MemoryIndex {
  if (options.tokens === 0 || rows.length === 0) {
    return { topics: [], leftOut: { topics: 0, items: 0 } };
  }

  let states = collectTopicRows(rows).map((row) => buildFirstState(row, options.openTopicItems));
  let index = toIndex(states);

  while (countTokens(renderIndex(index, options.ownerName, true)) > options.tokens) {
    const next = pickShrink(states);

    if (next === null) {
      break;
    }

    states = states.map((state, place) => (place === next.index ? next.state : state));
    index = toIndex(states);
  }

  return index;
}

function buildFirstState(row: TopicRow, openTopicItems: number): RowState {
  const foldedSubs = row.subTopics
    .filter((sub) => sub.gists.length > openTopicItems)
    .map((sub) => sub.name);

  return {
    row,
    isFolded: row.gists.length > openTopicItems && foldedSubs.length === row.subTopics.length,
    isDropped: false,
    foldedSubs,
  };
}

function toIndex(states: readonly RowState[]): MemoryIndex {
  const dropped = states.filter((state) => state.isDropped);

  return {
    topics: states.filter((state) => !state.isDropped).flatMap((state) => toIndexTopics(state)),
    leftOut: {
      topics: dropped.length,
      items: dropped.reduce((total, state) => total + state.row.gists.length, 0),
    },
  };
}

function toIndexTopics(state: RowState): readonly IndexTopic[] {
  const row = state.row;

  if (state.isFolded) {
    return [
      {
        ...toIndexTopic(row, row.name, row.gists, true),
        ...(row.subTopics.length === 0
          ? {}
          : {
              subTopics: row.subTopics.flatMap((sub) =>
                sub.gists.slice(0, 1).map((newest) => ({
                  name: sub.name,
                  count: sub.gists.length,
                  itemID: toItemID(newest.itemID),
                })),
              ),
            }),
      },
    ];
  }

  return [
    ...(row.directGists.length === 0 ? [] : [toIndexTopic(row, row.name, row.directGists, false)]),
    ...row.subTopics.map((sub) =>
      toIndexTopic(row, `${row.name}/${sub.name}`, sub.gists, state.foldedSubs.includes(sub.name)),
    ),
  ];
}

function toIndexTopic(
  row: TopicRow,
  topic: string,
  gists: readonly TopicGist[],
  isFolded: boolean,
): IndexTopic {
  const shown = isFolded ? gists.slice(0, FOLDED_GISTS) : gists;

  return {
    subject: row.subject,
    ...(row.about === null ? {} : { about: row.about }),
    topic,
    count: gists.length,
    isFolded,
    gists: shown.map((held) => ({
      itemID: toItemID(held.itemID),
      shortID: held.shortID,
      gist: held.gist,
    })),
  };
}
