// A folder that holds workspace packages, as the root package.json lists them
export type WorkspaceGroup = 'modules' | 'libs' | 'adapters' | 'apps' | 'migration' | 'testbeds';

export interface WorkspacePackage {
  // relative to the repo root, such as modules/core
  readonly folder: string;

  readonly group: WorkspaceGroup;

  // the name in its package.json, or null when it has none
  readonly name: string | null;

  // the tags in its turbo.json, or null when it has no turbo.json or no tags list
  readonly tags: readonly string[] | null;

  // the keys of its exports map, or null when it has none
  readonly exportKeys: readonly string[] | null;
}
