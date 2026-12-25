const MOST_KEY_CHARS = 44;
const MOST_VALUE_CHARS = 1024;

// The private properties after a write. Google drops one with a longer key and cuts a longer value, and
// says neither. A null takes one out.
export function mergePrivateProperties(
  stored: Readonly<Record<string, string>>,
  given: Readonly<Record<string, string | null>>,
): Record<string, string> {
  const kept = Object.entries(given).filter(([key]) => key.length <= MOST_KEY_CHARS);

  return Object.fromEntries(
    Object.entries({ ...stored, ...Object.fromEntries(kept) }).flatMap(([key, value]) =>
      value === null ? [] : [[key, value.slice(0, MOST_VALUE_CHARS)]],
    ),
  );
}
