import type { WebModule } from './types.ts';

// The subject types whose names may change with this event: those of each module that watches
// the event's kind. A read of everything, with no event kind, takes every type.
export function collectWatchedSubjectTypes(
  modules: readonly WebModule[],
  eventKind: string | null,
): readonly string[] {
  return modules.flatMap((module) =>
    module.subjects !== undefined &&
    (eventKind === null ||
      (module.watches ?? []).some((watch) => eventKind.startsWith(watch.eventKindPrefix)))
      ? module.subjects.types
      : [],
  );
}
