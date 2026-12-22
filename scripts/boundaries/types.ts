// A folder that holds workspace packages, as the root package.json lists them
export type WorkspaceGroup = 'modules' | 'libs' | 'adapters' | 'apps' | 'migration';

// What a package is, which decides the names a core package may not hold and the package map's order
export type PackageKind =
  | 'lib'
  | 'client'
  | 'core'
  | 'adapter'
  | 'feature'
  | 'distribution'
  | 'migration';

export interface WorkspacePackage {
  // relative to the repo root, such as modules/kernel
  readonly folder: string;

  readonly group: WorkspaceGroup;

  readonly kind: PackageKind;

  // the name in its package.json, or null when it has none
  readonly name: string | null;

  // the description in its package.json, or null when it has none
  readonly description: string | null;

  // the keys of its exports map, or null when it has none
  readonly exportKeys: readonly string[] | null;
}
