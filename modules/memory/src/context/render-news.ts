import { match } from 'ts-pattern';
import type { NewsItem } from '../news/news-output.ts';
import { QUOTES_LINE } from './constants.ts';
import { renderParts } from './render-parts.ts';
import { toPlainMarks } from './to-plain-marks.ts';
import { toQuoted } from './to-quoted.ts';

export interface NewsView {
  readonly ownerName: string;

  // how many changes the list leaves out
  readonly leftOut: number;
}

const OPENING_LINE = `Memory changed outside this conversation. Where a line differs from what you read earlier, the line holds. ${QUOTES_LINE}`;

export function renderNews(items: readonly NewsItem[], view: NewsView): string {
  const rest = view.leftOut;
  const formatItem = (item: NewsItem) => `- ${formatNewsLine(item, view.ownerName)}`;

  const withWords = items.flatMap((item) =>
    item.provenance === null ? [] : [{ ...item, provenance: item.provenance }],
  );

  return [
    OPENING_LINE,
    ...items.filter((item) => item.provenance === null).map((item) => formatItem(item)),
    ...renderParts(withWords, view.ownerName, formatItem),
    ...(rest === 0
      ? []
      : [
          `and ${rest} more ${rest === 1 ? 'change' : 'changes'}: read an item again with memory_recall`,
        ]),
  ].join('\n');
}

function formatNewsLine(item: NewsItem, ownerName: string): string {
  const name = `[${item.shortID}]`;

  const text =
    item.text === null ? 'its words could not be read' : toQuoted(toPlainMarks(item.text));

  const by = item.by === 'owner' ? ` by ${ownerName}` : '';

  return match(item.change)
    .with('remembered', () => `Remembered${by} ${name}: ${text}`)
    .with('edited', () => `Changed in memory${by} ${name}, which now reads: ${text}`)
    .with('restored', () => `Restored to memory${by} ${name}: ${text}`)
    .with('retired', () => `Retired from memory${by} ${name}: ${text}`)
    .with('ended', () => `Retired from memory by its end time ${name}: ${text}`)
    .with('forgotten', () => `${ownerName} forgot memory ${item.shortID}`)
    .exhaustive();
}
