import { join } from 'node:path';
import { readImportZones } from './read-import-zones.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';
import { renderPackageMap } from './render-package-map.ts';
import { replaceGeneratedBlock } from './replace-generated-block.ts';

export const codeLayoutPath = 'docs/architecture/code-layout.md';

export interface PackageMapDoc {
  // the code layout doc as it stands
  readonly current: string;

  // the doc with the package map rendered from the packages, or null when it lacks a marker
  readonly expected: string | null;
}

// The code layout doc and what it holds once its package map matches the packages and the edges.
export async function readPackageMap(root: string): Promise<PackageMapDoc> {
  const [packages, importZones, current] = await Promise.all([
    readWorkspacePackages(root),
    readImportZones(root),
    Bun.file(join(root, codeLayoutPath)).text(),
  ]);

  const map = renderPackageMap(packages, importZones);
  const withPackages = replaceGeneratedBlock(current, 'packages', map.packages);

  return {
    current,
    expected:
      withPackages === null ? null : replaceGeneratedBlock(withPackages, 'edges', map.edges),
  };
}
