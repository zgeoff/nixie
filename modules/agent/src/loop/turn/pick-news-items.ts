import type { SubjectRef } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { NewsItem } from '../render/render-news.ts';
import type { Opened } from './types.ts';

// The events that a record's payload keeps under the key, or none when it would not open.
export function pickNewsItems(opened: Opened | undefined, key: 'items' | 'news'): NewsItem[] {
  const items = opened?.kind === 'present' ? opened.payload[key] : undefined;

  return Array.isArray(items)
    ? items.flatMap((item: unknown) =>
        isRecord(item) && typeof item['atMs'] === 'number' && typeof item['text'] === 'string'
          ? [
              {
                atMs: item['atMs'],
                text: item['text'],
                isLiveOnly: item['isLiveOnly'] === true,
                ...pickSource(item['source']),
              },
            ]
          : [],
      )
    : [];
}

function pickSource(source: unknown): { readonly source?: SubjectRef } {
  return isRecord(source) && typeof source['type'] === 'string' && typeof source['id'] === 'string'
    ? { source: { type: source['type'], id: source['id'] } }
    : {};
}
