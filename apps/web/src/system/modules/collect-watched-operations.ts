import type { OperationName } from '@heynixie/contract';
import type { LiveWatch } from './types.ts';

// The operations to read again for an event of this kind, or every watched one for null, which a
// first open, a reconnect and the fallback period use.
export function collectWatchedOperations(
  watches: readonly LiveWatch[],
  eventKind: string | null,
  subjectType?: string,
): readonly OperationName[] {
  const matching =
    eventKind === null
      ? watches
      : watches.filter(
          (watch) =>
            eventKind.startsWith(watch.eventKindPrefix) &&
            (subjectType === undefined ||
              watch.subjectPrefixes === undefined ||
              watch.subjectPrefixes.some((prefix) => subjectType.startsWith(prefix))),
        );

  return [...new Set(matching.flatMap((watch) => watch.operations))];
}
