import { buildNixie } from '@heynixie/nixie';
import type { BuildForImport } from './types.ts';

// The standard distribution, as the import builds it.
export function buildNixieForImport(
  ...given: Parameters<BuildForImport>
): ReturnType<BuildForImport> {
  const nixie = buildNixie(...given);

  return {
    plan: nixie.plan,
    imports: nixie.imports,
    taskTools: nixie.built.assistant.listTaskTools(),
    close: () => nixie.built.search.close(),
  };
}
