import type { SubjectNamer, SubjectRef, WebModule } from '../modules/types.ts';

// The module that names subjects of this type, or null when the build includes none.
export function pickSubjectNamer(
  modules: readonly WebModule<string>[],
  subject: SubjectRef,
): SubjectNamer | null {
  return (
    modules
      .map((module) => module.subjects)
      .find((namer) => namer !== undefined && namer.types.includes(subject.type)) ?? null
  );
}
