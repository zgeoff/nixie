import type { StoredBody } from '../../items/build-memory-items.ts';

// The body that a change writes. A quote came with the old words, so the owner's own new words leave it
// behind.
export function pickWrittenBody(
  current: StoredBody,
  next: StoredBody,
  isByOwner: boolean,
): StoredBody {
  if (!isByOwner || next.text === current.text) {
    return next;
  }

  const { quote: _quote, ...rest } = next;

  return rest;
}
