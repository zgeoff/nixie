import type { OperationName } from '@heynixie/contract';
import type { WebModule } from './types.ts';

// The subject types whose names may change with what this operation reads: those of each module that
// watches it.
export function collectWatchedSubjectTypes(
  modules: readonly WebModule<string>[],
  operation: OperationName,
): readonly string[] {
  return modules.flatMap((module) =>
    module.subjects !== undefined &&
    (module.watches ?? []).some((watch) => watch.operations.includes(operation))
      ? module.subjects.types
      : [],
  );
}
