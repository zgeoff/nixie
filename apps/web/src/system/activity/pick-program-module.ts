import type { WebModule } from '../modules/types.ts';

// The name of the module whose program the operation runs, or null when it runs none.
export function pickProgramModule(
  operation: string,
  modules: readonly Pick<WebModule, 'name' | 'programOperations'>[],
): string | null {
  const runner = modules.find(
    (module) => module.programOperations?.some((name) => name === operation) === true,
  );

  return runner?.name ?? null;
}
