import { collectScrubbedKeys } from './collect-scrubbed-keys.ts';

// The same value with every string in it put through the scrub, the keys too, because a service can
// answer with a secret as a key. Any object that is no plain one, such as a Date, passes through as
// it is, so the plain-data check still refuses it and never sees it emptied.
export function scrubStrings(value: unknown, scrubText: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}
