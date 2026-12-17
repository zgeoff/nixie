import type { Parsed } from '../../types.ts';
import { toInvalid } from './to-invalid.ts';

// An absent list is valid. A present one holds at least one item, and each item reads.
export function parseList<Item>(
  value: unknown,
  path: string,
  parseItem: (item: unknown) => Item | null,
): Parsed<readonly Item[] | undefined> {
  if (value === undefined) {
    return { kind: 'valid', input: undefined };
  }

  if (!Array.isArray(value) || value.length === 0) {
    return toInvalid(`set ${path} to a list of at least one item, or leave it out`);
  }

  const items = value.map((item: unknown) => parseItem(item));
  const parsed = items.filter((item) => item !== null);

  return parsed.length === items.length
    ? { kind: 'valid', input: parsed }
    : toInvalid(`${path} holds an item it cannot read`);
}
