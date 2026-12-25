import type { OperationName } from '@heynixie/contract';
import type { WebModule } from './types.ts';

// The names of the modules whose marks on files may change with what this operation reads: each one
// that marks files and watches it.
export function collectWatchedFileMarkers(
  modules: readonly WebModule<string>[],
  operation: OperationName,
): readonly string[] {
  return modules
    .filter(
      (module) =>
        module.markFiles !== undefined &&
        (module.watches ?? []).some((watch) => watch.operations.includes(operation)),
    )
    .map((module) => module.name);
}
