// A folder that holds workspace packages, or is one, as the root package.json lists them
export type WorkspaceGroup = 'modules' | 'libs' | 'adapters' | 'apps' | 'migration' | 'verify';

// What a package is, which decides the names a core package may not hold and the package map's order
export type PackageKind =
  | 'lib'
  | 'client'
  | 'core'
  | 'adapter'
  | 'feature'
  | 'distribution'
  | 'migration'
  | 'verify';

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

export interface ImportZonesEdge {
  readonly name: string;

  // the zones whose files the edge covers
  readonly from: readonly string[];

  // the zones that those files may import, on an edge that lists them
  readonly allow?: readonly string[];
}

// The options of the import-zones rule that the package map and the edges' test read
export interface ImportZones {
  // the globs of each zone, by its name
  readonly zones: Readonly<Record<string, readonly string[]>>;

  readonly edges: readonly ImportZonesEdge[];
}

// A name that a file exports
export interface ExportedName {
  // relative to the repo root, such as modules/kernel/src/index.ts
  readonly file: string;

  readonly name: string;
}

// A file that a package's exports map opens to other packages
export interface PublicEntry {
  // relative to the repo root, such as modules/kernel/src/index.ts
  readonly file: string;

  // whether the entry is ./test-utils, whose users are tests
  readonly isForTests: boolean;

  // whether it exports every name of another file with an export *
  readonly hasStar: boolean;

  // whether a JSDoc tag in it makes knip leave a name out of its report
  readonly hasHidingTag: boolean;
}
