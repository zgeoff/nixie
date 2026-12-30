// A folder that holds workspace packages, or is one, as the root package.json lists them
export type WorkspaceGroup =
  | 'modules'
  | 'libs'
  | 'adapters'
  | 'apps'
  | 'deploy'
  | 'testing'
  | 'verify';

// What a package is, which decides the names a core package may not hold and the package map's order
export type PackageKind =
  | 'lib'
  | 'client'
  | 'core'
  | 'adapter'
  | 'feature'
  | 'distribution'
  | 'deployment'
  | 'testing'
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

  // every package its package.json depends on, in any dependency field
  readonly dependencyNames: readonly string[];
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

// A name that a file imports or exports, and where it comes from
export interface ImportedName {
  // relative to the repo root, or null for a package from outside the workspace
  readonly file: string | null;

  // the name in that file, or null for the whole file, as a namespace import takes it
  readonly name: string | null;
}

// What a file imports, exports and declares
export interface SourceModule {
  // relative to the repo root, such as modules/kernel/src/index.ts
  readonly file: string;

  // by the name this file reads each by
  readonly imports: ReadonlyMap<string, ImportedName>;

  // by the name other files read each by, and from this file itself for a name declared here
  readonly exports: ReadonlyMap<string, ImportedName>;

  // the files whose names an export * passes on
  readonly stars: readonly string[];

  // the syntax nodes that declare each name at the top of the file
  readonly declarations: ReadonlyMap<string, readonly unknown[]>;
}

export interface ExportsMapEntry {
  // the subpath in the exports map, such as . or ./test-utils
  readonly key: string;

  // relative to the repo root, such as modules/kernel/src/index.ts
  readonly file: string;
}

// How product code uses the members of objects, by name alone, whatever object each is on
export interface MemberUses {
  // the members that some code reads
  readonly read: ReadonlySet<string>;

  // the members that some code gives a value
  readonly set: ReadonlySet<string>;
}

// The checked-in list of a package's public names, beside what the code has
export interface PublicNames {
  // the lines of the list, none while it doesn't exist
  readonly listed: readonly string[];

  // the lines it holds once it matches the code
  readonly expected: readonly string[];
}
