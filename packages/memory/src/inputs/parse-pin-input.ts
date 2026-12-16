import type { Parsed } from '@heynixie/core';
import type { PinInput } from '../types.ts';
import { parseItemReference } from './parse-item-reference.ts';

const PIN_FIELDS = new Set(['item', 'version', 'isPinned']);

export function parsePinInput(input: unknown): Parsed<PinInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with item, version and isPinned' };
  }

  const unknown = Object.keys(input).find((field) => !PIN_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; pin takes only item, version and isPinned`,
    };
  }

  if (!('isPinned' in input) || typeof input.isPinned !== 'boolean') {
    return { kind: 'invalid', issue: 'set isPinned to true to pin the item, or false to unpin it' };
  }

  const reference = parseItemReference(input);

  return reference.kind === 'invalid'
    ? reference
    : { kind: 'valid', input: { ...reference.input, isPinned: input.isPinned } };
}
