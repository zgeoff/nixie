import type { SubjectRef } from '@heynixie/kernel';
import { ALL_PINS_SHOWN, MEMORY_ITEM_TYPE, SHOWN_NEWS_PREFIX } from '../constants.ts';
import type { ToldPin } from '../inputs/context-input.ts';
import type { ContextOutput } from '../operations/reads/build-context.ts';
import { renderIndex } from '../topics/render-index.ts';
import type { RecalledItem } from '../types.ts';
import { collectMemoryFacts } from './collect-memory-facts.ts';
import type { MemoryView } from './collect-memory-facts.ts';
import { formatElementsLine } from './format-elements-line.ts';
import { formatItemCount } from './format-item-count.ts';
import { renderElements } from './render-elements.ts';
import { renderMemory } from './render-memory.ts';
import { renderNews } from './render-news.ts';
import { toShownMemory } from './to-shown-memory.ts';
import { toShownPin } from './to-shown-pin.ts';
import { toShownUnreadPin } from './to-shown-unread-pin.ts';

export type ContextItems = Omit<ContextOutput, 'searchMode' | 'fallback'>;

export interface MemoryContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];
  readonly shownItems: readonly string[];

  // The type that the block takes in a transcript that it opens.
  readonly opensAs?: string;
}

export interface ContextView extends MemoryView {
  // The pins the thread's next request tells of, so it needs only what changed, or null when it
  // says nothing of them.
  readonly told: readonly ToldPin[] | null;

  // Whether the thread hears of changes made elsewhere, so its blocks say how far it was told.
  readonly includesNews: boolean;
}

// The pins or their changes, the index as a transcript opens, the news, the turn's matches and the
// step's. Each element has the item's short ID and version, so the model can edit it. Each item is a
// source, so a forget erases the transcript's copy; its shown item names the last words version.
export function collectContextBlocks(
  output: ContextItems,
  view: ContextView,
): readonly MemoryContextBlock[] {
  return [
    ...buildPinsBlock(output, view),
    ...buildIndexBlock(output, view),
    ...buildNewsBlock(output, view),
    ...buildItemsBlock('Memory that may bear on this turn', output, output.triggered, view),
    ...collectRelatedBlocks(output, view),
  ];
}

export function collectRelatedBlocks(
  output: Pick<ContextItems, 'related' | 'key'>,
  view: MemoryView,
): readonly MemoryContextBlock[] {
  return buildItemsBlock('Memory that may bear on what you just did', output, output.related, view);
}

function buildPinsBlock(output: ContextItems, view: ContextView): readonly MemoryContextBlock[] {
  const told = view.told;
  const text = told === null ? renderPins(output, view) : renderPinChanges(output, told, view);

  if (text === null) {
    return [];
  }

  return [
    {
      title: 'Pinned memory',
      text,
      ...(told === null ? { opensAs: 'pinned-memory' } : {}),
      sources: toSources(output.pinned),
      shownItems: [
        ...(told === null ? [ALL_PINS_SHOWN] : []),

        // A change that these lines tell of is no news later.
        ...(view.includesNews ? [`${SHOWN_NEWS_PREFIX}${output.seq}`] : []),
        ...output.pinned.flatMap((item) => [
          toShownMemory(item.itemID, item.wordsVersion),
          toShownPin(item.itemID, item.wordsVersion),
        ]),
        ...output.unread.map((item) => toShownUnreadPin(item.itemID, item.version)),
        ...output.unpinned.map((item) => toShownPin(item.itemID, 0)),
      ],
    },
  ];
}

// The words for every pinned item as a transcript opens, also when nothing is pinned.
function renderPins(items: ContextItems, view: ContextView): string {
  if (items.core.items === 0) {
    return 'Nothing is pinned in your memory.';
  }

  return [
    `From your memory, things you always keep in mind, as they stood when this session opened. ${formatElementsLine(items.key, view.ownerName)}`,
    ...items.unread.map((item) => formatUnread(item.shortID)),
    ...renderElements(items.pinned, { key: items.key, ownerName: view.ownerName }, (item) =>
      renderItem(items, item, view),
    ),
  ].join('\n');
}

function formatUnread(shortID: string): string {
  return `- [${shortID}] is pinned, and its words could not be read.`;
}

// One item, after what changed about its pin when that is what the block tells of.
function renderItem(
  output: Pick<ContextItems, 'key'>,
  item: RecalledItem,
  view: MemoryView,
  change?: 'pinned' | 'changed',
): string {
  return renderMemory({
    key: output.key,
    attributes: [
      ...(change === undefined ? [] : [['change', change] as const]),
      ...collectMemoryFacts(item, view),
    ],
    text: item.text,
    quote: item.quote,
  });
}

// The words for what changed since the thread was told of the pins, or null when nothing did.
function renderPinChanges(
  items: ContextItems,
  told: readonly ToldPin[],
  view: ContextView,
): string | null {
  const toldIDs = new Set(told.filter((pin) => pin.version > 0).map((pin) => pin.itemID));

  const lines = [
    ...items.unread.map((item) => formatUnread(item.shortID)),
    ...items.unpinned.map((item) => `- ${item.isEnded ? 'Ended' : 'Unpinned'} [${item.shortID}]`),
    ...renderElements(items.pinned, { key: items.key, ownerName: view.ownerName }, (item) => {
      const change = toldIDs.has(item.itemID) ? 'changed' : 'pinned';

      return renderItem(items, item, view, change);
    }),
  ];

  if (lines.length === 0) {
    return null;
  }

  const core = items.core;

  return [
    `The pinned memory changed since your last turn. Where these differ from the pinned memory this session opened with, or from anything said earlier, these hold. ${formatElementsLine(items.key, view.ownerName)}`,
    ...lines,
    `Pinned memory now: ${formatItemCount(core.items)}, ${core.tokens} of ${core.budgetTokens} tokens.`,
  ].join('\n');
}

function toSources(items: readonly { readonly itemID: string }[]): readonly SubjectRef[] {
  return items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID }));
}

function buildIndexBlock(output: ContextItems, view: ContextView): readonly MemoryContextBlock[] {
  const index = { topics: output.index, leftOut: output.indexLeftOut };

  return output.index.length === 0 && output.indexLeftOut.topics === 0
    ? []
    : [
        {
          title: 'Memory index',
          text: renderIndex(index, view.ownerName),
          opensAs: 'memory-index',
          sources: toSources(output.index.flatMap((topic) => topic.gists)),
          shownItems: [],
        },
      ];
}

function buildNewsBlock(output: ContextItems, view: ContextView): readonly MemoryContextBlock[] {
  const news = output.news;

  return news.length === 0 || !view.includesNews
    ? []
    : [
        {
          title: 'Memory news',
          text: renderNews(news, {
            ownerName: view.ownerName,
            leftOut: output.newsLeftOut,
          }),
          sources: toSources(news.filter((item) => item.change !== 'forgotten')),
          shownItems: [
            ...news.flatMap((item) =>
              item.wordsVersion === null ? [] : [toShownMemory(item.itemID, item.wordsVersion)],
            ),
            `${SHOWN_NEWS_PREFIX}${output.seq}`,
          ],
        },
      ];
}

function buildItemsBlock(
  title: string,
  output: Pick<ContextItems, 'key'>,
  items: ContextItems['related'],
  view: MemoryView,
): readonly MemoryContextBlock[] {
  return items.length === 0
    ? []
    : [
        {
          title,
          text: [
            formatElementsLine(output.key, view.ownerName),
            ...renderElements(items, { key: output.key, ownerName: view.ownerName }, (item) =>
              renderItem(output, item, view),
            ),
          ].join('\n'),
          sources: toSources(items),
          shownItems: items.map((item) => toShownMemory(item.itemID, item.wordsVersion)),
        },
      ];
}
