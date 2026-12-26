import type { JsonObject } from '@heynixie/kernel';
import type { NewsItem } from '../render/render-news.ts';

// An item as a record keeps it, with the message it copies, so a later copy can name that message too.
export function toNewsWords(item: NewsItem): JsonObject {
  const source = item.source;

  return {
    atMs: item.atMs,
    text: item.text,
    isLiveOnly: item.isLiveOnly,
    ...(source === undefined ? {} : { source: { type: source.type, id: source.id } }),
  };
}
