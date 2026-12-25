import { isRecord } from '@zgeoff/std';

// A rule's condition lists as its note and its words. The raw expression stays out of a listing,
// because the words say what the rule checks.
export function toRulesListing(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => toRulesListing(item));
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]): readonly [string, unknown][] => {
      if (key !== 'condition') {
        return [[key, toRulesListing(item)]];
      }

      return isRecord(item)
        ? [[key, Object.fromEntries(Object.entries(item).filter(([name]) => name !== 'cel'))]]
        : [];
    }),
  );
}
