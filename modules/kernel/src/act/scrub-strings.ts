// The same plain value with every string in it put through the scrub. A key names a field, so it stays.
export function scrubStrings(value: unknown, scrubText: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => scrubStrings(item, scrubText));
  }

  // Anything else stays as it is, so the check for plain data still refuses it.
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

function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}
