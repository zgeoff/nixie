import type { WorkspaceGroup } from './types.ts';

// The tag each package in a workspace folder takes, unless its folder is reserved for another tag.
// Every tag here has its dependency rule in the root turbo.json.
export const folderTags: Readonly<Record<WorkspaceGroup, readonly string[]>> = {
  modules: ['feature'],
  libs: ['lib'],
  adapters: ['adapter'],
  apps: ['distribution'],
  migration: ['migration'],
  testbeds: ['testbed'],
};
