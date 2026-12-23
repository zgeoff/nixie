import type { WebModule } from './types.ts';

// The modules whose pages the session can use: each one that needs no operation, and each one that
// needs some and has at least one of them.
export function pickUsableModules(
  modules: readonly WebModule[],
  heldOperations: ReadonlySet<string>,
): readonly WebModule[] {
  return modules.filter(
    (module) => module.needs === undefined || module.needs.some((name) => heldOperations.has(name)),
  );
}
