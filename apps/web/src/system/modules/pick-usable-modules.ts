import type { WebModule } from './types.ts';

// The modules whose pages the session can use: each one that needs no operation, and each one that
// needs some and has at least one of them.
export function pickUsableModules(
  modules: readonly WebModule<string>[],
  heldOperations: ReadonlySet<string>,
): readonly WebModule<string>[] {
  return modules.filter((module) => {
    const needs = module.needs ?? [];

    return needs.length === 0 || needs.some((name) => heldOperations.has(name));
  });
}
