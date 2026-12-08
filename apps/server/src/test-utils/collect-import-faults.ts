import type { ImportLeak } from './types';

// One fault per feature module that a core module depends on.
export function collectImportFaults(leaks: readonly ImportLeak[]): string[] {
  return leaks.map(
    (leak) =>
      `${leak.directory} depends on ${leak.importName}, and a core module may not depend on a feature module. Move the code into the feature's package, or fill a core list from the composition root.`,
  );
}
