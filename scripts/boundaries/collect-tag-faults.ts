import { folderTags } from './folder-tags.ts';
import { reservedTags } from './reserved-tags.ts';
import type { WorkspacePackage } from './types.ts';

// turbo boundaries checks a package only by the tags it has, so a package with no tag passes every
// rule. Returns one line per package that turbo would let through unchecked, whose name or exports
// map would let another package reach past its public entry, or that the package map can't describe.
export function collectTagFaults(packages: readonly WorkspacePackage[]): string[] {
  return packages.flatMap((workspacePackage) => [
    ...collectTagFault(workspacePackage),
    ...collectNameFault(workspacePackage),
    ...collectExportsFault(workspacePackage),
    ...collectDescriptionFault(workspacePackage),
  ]);
}

function collectTagFault(workspacePackage: WorkspacePackage): string[] {
  const reserved = reservedTags[workspacePackage.folder];
  const allowed = reserved === undefined ? folderTags[workspacePackage.group] : [reserved];
  const tags = workspacePackage.tags;
  const hint = `give ${workspacePackage.folder}/turbo.json "tags": ["<tag>"] with one of: ${allowed.join(', ')}`;

  if (tags === null || tags.length === 0) {
    return [`${workspacePackage.folder} has no boundary tag; ${hint}`];
  }

  if (tags.length > 1) {
    return [`${workspacePackage.folder} has ${tags.length} tags; ${hint}`];
  }

  const [tag] = tags;

  const reservedNote =
    workspacePackage.group === 'modules' && reserved === undefined
      ? '. Only the packages that scripts/boundaries/reserved-tags.ts names take a tag other than feature'
      : '';

  return tag !== undefined && allowed.includes(tag)
    ? []
    : [
        `${workspacePackage.folder} has the tag ${tag}, which ${workspacePackage.folder} doesn't allow; ${hint}${reservedNote}`,
      ];
}

const scope = '@heynixie/';

function collectNameFault(workspacePackage: WorkspacePackage): string[] {
  const folderName = workspacePackage.folder.split('/').at(-1) ?? '';

  const expected =
    workspacePackage.group === 'testbeds'
      ? `${scope}${folderName}-testbed`
      : `${scope}${folderName}`;

  return workspacePackage.name === expected
    ? []
    : [
        `${workspacePackage.folder} is named ${workspacePackage.name ?? 'nothing'}; name it ${expected}`,
      ];
}

function collectExportsFault(workspacePackage: WorkspacePackage): string[] {
  const keys = workspacePackage.exportKeys;

  if (workspacePackage.group === 'testbeds') {
    return keys === null
      ? []
      : [
          `${workspacePackage.folder} has an exports map; a testbed exports nothing, because nothing depends on it`,
        ];
  }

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
