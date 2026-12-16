import type { WriteTx } from '@heynixie/core';
import { parseItemContent } from '../state/parse-item-content.ts';
import type { ItemContent } from '../types.ts';

// The content an item's content event holds, or null once that event is erased.
export function readItemContent(tx: WriteTx, contentEventID: string): ItemContent | null {
  const opened = tx.readPayload(contentEventID);

  if (opened.kind === 'erased') {
    return null;
  }

  if (opened.kind === 'damaged') {
    throw new Error(`memory content event ${contentEventID} is damaged: ${opened.detail}`);
  }

  const parsed = parseItemContent('memory content', opened.payload);

  if (parsed.kind === 'invalid') {
    throw new Error(`memory content event ${contentEventID} is malformed: ${parsed.issue}`);
  }

  return parsed.input;
}
