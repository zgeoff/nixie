import type { Parsed } from '@heynixie/core';
import type { ItemVersionInput } from '../types.ts';
import { parseItemReference } from './parse-item-reference.ts';

export function parseItemVersionInput(input: unknown): Parsed<ItemVersionInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with item and version' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'item' && field !== 'version');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; this takes only item and version` };
  }

  return parseItemReference(input);
}
