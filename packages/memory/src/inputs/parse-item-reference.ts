import type { Parsed } from '@heynixie/core';
import { MAX_ID_LENGTH } from '../constants.ts';
import type { ItemVersionInput } from '../types.ts';

// The item and version that every change to an existing item names, so a change made from a stale
// read is refused.
export function parseItemReference(input: object): Parsed<ItemVersionInput> {
  if (!('item' in input) || typeof input.item !== 'string' || input.item.trim() === '') {
    return { kind: 'invalid', issue: 'set item to the item ID or short ID that recall showed' };
  }

  if (input.item.length > MAX_ID_LENGTH) {
    return { kind: 'invalid', issue: `shorten item to at most ${MAX_ID_LENGTH} characters` };
  }

  if (
    !('version' in input) ||
    typeof input.version !== 'number' ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1
  ) {
    return { kind: 'invalid', issue: 'set version to the version that recall showed' };
  }

  return { kind: 'valid', input: { item: input.item.trim(), version: input.version } };
}
