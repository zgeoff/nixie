import type { JsonValue } from '../core-tier/types.ts';

// The same value with every string and number put through the scrub, the keys included, because a key
// can be a word the user chose. A number the scrub changes becomes its scrubbed text.
export function scrubJSON(value: JsonValue, scrubText: (text: string) => string): JsonValue {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (typeof value === 'number') {
    const text = String(value);
    const scrubbed = scrubText(text);

    return scrubbed === text ? value : scrubbed;
  }

  if (isList(value)) {
    return value.map((item) => scrubJSON(item, scrubText));
  }

  if (typeof value === 'object' && value !== null) {
    const keys = collectScrubbedKeys(Object.keys(value), scrubText);

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        keys.get(key) ?? scrubText(key),
        scrubJSON(item, scrubText),
      ]),
    );
  }

  return value;
}

// Array.isArray narrows no readonly array.
function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

// Each key with its scrubbed text. Two keys that scrub to the same text would drop one of their
// values, so a later one takes a number, and a key the scrub leaves alone keeps its name.
function collectScrubbedKeys(
  keys: readonly string[],
  scrubText: (text: string) => string,
): ReadonlyMap<string, string> {
  const scrubbed = new Map(keys.map((key) => [key, scrubText(key)]));
  const taken = new Set(keys.filter((key) => scrubbed.get(key) === key));

  for (const [key, text] of scrubbed) {
    if (text === key) {
      continue;
    }

    let name = text;

    for (let count = 2; taken.has(name); count += 1) {
      name = scrubText(`${text} ${String(count)}`);
    }

    taken.add(name);
    scrubbed.set(key, name);
  }

  return scrubbed;
}
