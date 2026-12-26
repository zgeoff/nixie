import { collectScrubbedKeys } from './collect-scrubbed-keys.ts';

// The same value with every string, key and long number put through the scrub. A number that the scrub
// changes becomes text, whatever the output schema says. An object that is no plain one, such as a
// Date, passes through as it is, so the plain-data check still refuses it and never sees it emptied.
export function scrubStrings(value: unknown, scrubText: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (typeof value === 'number') {
    return scrubNumber(value, scrubText);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => scrubStrings(item, scrubText));
  }

  if (isPlainObject(value)) {
    const keys = collectScrubbedKeys(Object.keys(value), scrubText);

    return Object.fromEntries(
      Object.entries(value).map(([key, item]: [string, unknown]) => [
        keys.get(key) ?? scrubText(key),
        scrubStrings(item, scrubText),
      ]),
    );
  }

  return value;
}

// A card's 3-digit code would match an ordinary count or a fraction, so only a long whole number is
// scrubbed.
function scrubNumber(value: number, scrubText: (text: string) => string): number | string {
  const text = String(value);

  if (!/^-?\d{8,}$/u.test(text)) {
    return value;
  }

  const scrubbed = scrubText(text);

  return scrubbed === text ? value : scrubbed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}
