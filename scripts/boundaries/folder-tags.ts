import type { WorkspaceGroup } from './types.ts';

// The tags a package may take in each workspace folder. Every tag here has its dependency rule in
// the root turbo.json.
export const folderTags: Readonly<Record<WorkspaceGroup, readonly string[]>> = {
  packages: ['lib', 'core', 'adapter', 'feature'],
  distributions: ['distribution'],
  migration: ['migration'],
  testbeds: ['testbed'],
};
