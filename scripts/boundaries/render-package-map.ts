import { folderTags } from './folder-tags.ts';
import { reservedTags } from './reserved-tags.ts';
import type { TagRule, WorkspaceGroup, WorkspacePackage } from './types.ts';

export interface PackageMap {
  // the table of every package, with its tag, what it holds and its subpaths
  readonly packages: string;

  // the table of every tag, with its folders and what it may depend on
  readonly tags: string;
}

// The package map of the code layout doc, from each package's own files and the tag rules, so the
// doc can't drift from what bun run boundaries checks. Each table is aligned as oxfmt aligns it.
export function renderPackageMap(
  packages: readonly WorkspacePackage[],
  tagRules: readonly TagRule[],
): PackageMap {
  const groups = Object.keys(folderTags);
  const tagOrder = tagRules.map((rule) => rule.tag);

  const sorted = packages.toSorted(
    (left, right) =>
      groups.indexOf(left.group) - groups.indexOf(right.group) ||
      tagOrder.indexOf(left.tags?.[0] ?? '') - tagOrder.indexOf(right.tags?.[0] ?? '') ||
      left.folder.localeCompare(right.folder),
  );

  return {
    packages: renderTable(
      ['Package', 'Tag', 'Holds', 'Subpaths beside `.`'],
      sorted.map((workspacePackage) => [
        `\`${workspacePackage.folder}\``,
        (workspacePackage.tags ?? []).join(', '),
        workspacePackage.description ?? '',
        (workspacePackage.exportKeys ?? [])
          .filter((key) => key !== '.')
          .map((key) => `\`${key}\``)
          .join(', '),
      ]),
    ),
    tags: renderTable(
      ['Tag', 'Folder', 'May depend on'],
      tagRules.map((rule) => [`\`${rule.tag}\``, renderFolders(rule.tag), rule.allow.join(', ')]),
    ),
  };
}

function renderTable(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = header.map((cell, column) =>
    Math.max(3, cell.length, ...rows.map((row) => (row[column] ?? '').length)),
  );

  const renderRow = (cells: readonly string[]): string =>
    `| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ')} |`;

  return [
    renderRow(header),
    renderRow(widths.map((width) => '-'.repeat(width))),
    ...rows.map((row) => renderRow(row)),
  ].join('\n');
}

// A folder whose packages all take the tag, or, marked reserved, a folder where only the packages
// that reserved-tags.ts names take it.
function renderFolders(tag: string): string {
  const own = Object.entries(folderTags)
    .filter(([, tags]) => tags.includes(tag))
    .map(([group]) => `\`${group}/\``);

  const reserved = [
    ...new Set(
      Object.entries(reservedTags)
        .filter(([, reservedTag]) => reservedTag === tag)
        .map(([folder]) => `\`${pickGroup(folder)}/\``),
    ),
  ];

  return reserved.length === 0 ? own.join(', ') : [...own, ...reserved, 'reserved'].join(', ');
}

function pickGroup(folder: string): WorkspaceGroup | string {
  return folder.split('/')[0] ?? folder;
}
