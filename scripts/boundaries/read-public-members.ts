import { collectPublicNames } from './collect-public-names.ts';
import { readExportsMap } from './read-exports-map.ts';
import { readSourceModules } from './read-source-modules.ts';
import { readWorkspaceFiles } from './read-workspace-files.ts';
import type { SourceModule, WorkspacePackage } from './types.ts';

// The public names of each module and lib but the kernel, with the members of the types that the
// package itself declares.
export async function readPublicMembers(
  root: string,
  packages: readonly WorkspacePackage[],
): Promise<string[]> {
  const names: string[] = [];

  const checked = new Set<string>();

  let workspaceFiles: ReadonlyMap<string, string> | undefined;

  // Keep the paths checked on earlier walks, and release each package's syntax trees before the next.
  for (const workspacePackage of packages) {
    const folder = workspacePackage.folder;
    const group = workspacePackage.group;
    const name = workspacePackage.name;

    if (name === null || folder === 'modules/kernel' || (group !== 'modules' && group !== 'libs')) {
      continue;
    }

    const exportsMap = await readExportsMap(root, folder);

    workspaceFiles ??= await readWorkspaceFiles(root);

    const entries = exportsMap.filter((entry) => !entry.key.startsWith('./test-utils'));
    const prefix = `${folder}/`;

    const reached = await readSourceModules(
      root,
      entries.map((entry) => entry.file),
      { workspaceFiles, checked, prefix },
    );

    const modules = new Map<string, SourceModule>();

    for (const [file, source] of reached) {
      checked.add(file);

      if (file.startsWith(prefix)) {
        modules.set(file, source);
      }
    }

    names.push(
      ...collectPublicNames({ packageName: name, entries, modules, closedTypes: new Set() }),
    );
  }

  return names;
}
