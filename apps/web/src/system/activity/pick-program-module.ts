import type { WebModule } from '../modules/types.ts';

// The name of the module whose program the operation runs, or null when it runs none. An action that
// could not be read has no operation, and counts as a program, so nothing goes unsaid.
export function pickProgramModule(
  operation: string | null,
  modules: readonly Pick<WebModule<string>, 'name' | 'programOperations'>[],
): string | null {
  const runner = modules.find(
    (module) =>
      module.programOperations?.some((name) => operation === null || name === operation) === true,
  );

  return runner?.name ?? null;
}
