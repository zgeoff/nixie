import type { NameLeaksConfig } from '@zgeoff/chex/config';
import type { WorkspacePackage } from './types.ts';

// A core package serves every feature, so its code holds no feature's name: the folders are the
// src folders of the core packages, and the names are the folder names of the feature packages.
export function pickNameLeaks(packages: readonly WorkspacePackage[]): NameLeaksConfig {
  return {
    folders: packages
      .filter((workspacePackage) => workspacePackage.tags?.includes('core') === true)
      .map((workspacePackage) => `${workspacePackage.folder}/src`),
    names: packages
      .filter((workspacePackage) => workspacePackage.tags?.includes('feature') === true)
      .map((workspacePackage) => workspacePackage.folder.split('/').at(-1) ?? ''),
  };
}
