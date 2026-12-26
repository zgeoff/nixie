import type { WorkspacePackage } from './types.ts';

// Returns one line per package whose name or exports map would let another package reach past its
// public entry, or that the package map can't describe.
export function collectPackageFaults(packages: readonly WorkspacePackage[]): string[] {
  return packages.flatMap((workspacePackage) => [
    ...collectNameFault(workspacePackage),
    ...collectExportsFault(workspacePackage),
    ...collectDescriptionFault(workspacePackage),
  ]);
}

const scope = '@heynixie/';

// What a name says beside its folder, so that a package for tests reads as one where it is imported.
const namePrefixes: Partial<Record<WorkspacePackage['group'], string>> = { testing: 'test-' };

function collectNameFault(workspacePackage: WorkspacePackage): string[] {
  const folderName = workspacePackage.folder.split('/').at(-1) ?? '';
  const expected = `${scope}${namePrefixes[workspacePackage.group] ?? ''}${folderName}`;

  return workspacePackage.name === expected
    ? []
    : [
        `${workspacePackage.folder} is named ${workspacePackage.name ?? 'nothing'}; name it ${expected}`,
      ];
}

function collectExportsFault(workspacePackage: WorkspacePackage): string[] {
  const keys = workspacePackage.exportKeys;

  if (keys === null || !keys.includes('.')) {
    return [
      `${workspacePackage.folder} has no "." export; add "exports": { ".": "./src/index.ts" } to its package.json`,
    ];
  }

  const wildcard = keys.find((key) => key.includes('*'));

  return wildcard === undefined
    ? []
    : [
        `${workspacePackage.folder} exports the pattern ${wildcard}, which opens its private files; export each public entry by name`,
      ];
}

function collectDescriptionFault(workspacePackage: WorkspacePackage): string[] {
  return workspacePackage.description === null || workspacePackage.description === ''
    ? [
        `${workspacePackage.folder} has no description; add "description" to its package.json, saying what it holds, and run bun run package-map`,
      ]
    : [];
}
