// The same value with every string in it put through the scrub. A key names a field, so it stays.
// Only arrays and plain objects are walked: any other object, such as a Date, passes through as it
// is, so the plain-data check still refuses it and never sees it emptied.
export function scrubStrings(value: unknown, scrubText: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => scrubStrings(item, scrubText));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]: [string, unknown]) => [
        key,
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
