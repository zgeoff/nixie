import type { WebModule } from './types.ts';

// Throws on a name in the order of the notices that no module of the build has. The message names it,
// which an invariant's wouldn't in a production build.
export function requireNoticeModules(
  modules: readonly WebModule[],
  names: readonly string[],
): void {
  const missing = names.filter((name) => modules.every((module) => module.name !== name));

  if (missing.length > 0) {
    throw new Error(
      `startWeb got notices of modules that it has none of: ${missing.join(', ')}. The modules are ${modules.map((module) => module.name).join(', ')}`,
    );
  }
}
