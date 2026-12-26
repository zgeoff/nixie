import type { PackageKind, WorkspaceGroup } from './types.ts';

// The kind of each package in a workspace folder, unless reserved-kinds.ts gives it another.
export const folderKinds: Readonly<Record<WorkspaceGroup, PackageKind>> = {
  modules: 'feature',
  libs: 'lib',
  adapters: 'adapter',
  apps: 'distribution',
  migration: 'migration',
  deploy: 'deployment',
  testing: 'testing',
  verify: 'verify',
};
