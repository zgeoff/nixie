import { isRecord } from '@zgeoff/std';

// The parsed values of only the keys the caller's patch names with a value. A key given as undefined
// counts as not named, and a default the schema fills in for a key the patch left out is dropped,
// so a change never writes a key nobody asked for.
export function collectNamedValues(
  patch: unknown,
  parsed: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  if (!isRecord(patch)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(parsed).filter(
      ([key, value]) =>
        value !== undefined && Object.hasOwn(patch, key) && patch[key] !== undefined,
    ),
  );
}
