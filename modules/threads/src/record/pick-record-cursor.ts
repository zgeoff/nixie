import type { FoundPlace } from './read-found-page.ts';

// Where a page of the record starts: after a place in time order, after a found message, or at a
// place in one message's text.
export type RecordCursor =
  | { readonly kind: 'none' }
  | { readonly kind: 'page'; readonly seq: number }
  | { readonly kind: 'found'; readonly place: FoundPlace }
  | { readonly kind: 'message'; readonly start: number };

// The input's pattern already holds after to one of the three forms.
export function pickRecordCursor(after: string | undefined): RecordCursor {
  if (after === undefined) {
    return { kind: 'none' };
  }

  if (after.startsWith('m')) {
    return { kind: 'message', start: Number(after.slice(1)) };
  }

  const [first = '0', second] = after.split('_');

  return second === undefined
    ? { kind: 'page', seq: Number(first) }
    : { kind: 'found', place: { rank: Number(first), seq: Number(second) } };
}
