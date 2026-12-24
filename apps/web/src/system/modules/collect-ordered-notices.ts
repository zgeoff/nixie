import type { WebModule } from './types.ts';

// The modules in the order their notices stand: the named ones first, then the rest in the bar's order.
export function collectOrderedNotices(
  modules: readonly WebModule[],
  names: readonly string[],
): readonly WebModule[] {
  // a session may hold none of what a named module needs, so its module can be missing here
  const named = names.flatMap((name) => modules.filter((module) => module.name === name));

  return [...new Set([...named, ...modules])];
}
