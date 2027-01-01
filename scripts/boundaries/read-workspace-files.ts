import { join } from 'node:path';
import { readExportsMap } from './read-exports-map.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

// The file that each import path of a workspace package opens, such as @heynixie/events.
export async function readWorkspaceFiles(root: string): Promise<ReadonlyMap<string, string>> {
  const packages = await readWorkspacePackages(root);

  const files = await Promise.all(
    packages.map(async (workspacePackage) => {
      const entries = await readExportsMap(root, workspacePackage.folder);

      return entries.map(
        (entry) => [join(workspacePackage.name ?? '', entry.key), entry.file] as const,
      );
    }),
  );

  return new Map(files.flat());
}
