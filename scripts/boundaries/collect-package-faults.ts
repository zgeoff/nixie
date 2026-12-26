import type { WorkspacePackage } from './types.ts';

// Returns one line per package whose name or exports map would let another package reach past its
// public entry, or that the package map can't describe.
export function collectPackageFaults(packages: readonly WorkspacePackage[]): string[] {
  const shared = new Set(
    packages
      .filter((workspacePackage) => ['core', 'lib'].includes(workspacePackage.kind))
      .map((workspacePackage) => workspacePackage.name),
  );

  return packages.flatMap((workspacePackage) => [
    ...collectNameFault(workspacePackage),
    ...collectExportsFault(workspacePackage),
    ...collectDescriptionFault(workspacePackage),
    ...collectTestingDependencyFaults(workspacePackage, shared),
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

// The one adapter a package for tests may depend on, because core search runs on its keyword index.
const testingAdapter = '@heynixie/store-sqlite';

// A test helper serves every feature, so it depends on none. shared holds the names of the core
// packages and libs.
function collectTestingDependencyFaults(
  workspacePackage: WorkspacePackage,
  shared: ReadonlySet<string | null>,
): string[] {
  if (workspacePackage.kind !== 'testing') {
    return [];
  }

  return workspacePackage.dependencyNames
    .filter((name) => name.startsWith(scope) && name !== testingAdapter && !shared.has(name))
    .map(
      (name) =>
        `${workspacePackage.folder} depends on ${name}; a package under testing/ depends only on core packages, libs and ${testingAdapter}, so remove it from its package.json and let the test pass it in`,
    );
}
