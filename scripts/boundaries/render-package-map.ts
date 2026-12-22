import type { ImportZonesOptions } from '@zgeoff/oxlint-config/import-zones';
import { folderKinds } from './folder-kinds.ts';
import type { WorkspacePackage } from './types.ts';

export interface PackageMap {
  // the table of every package, with its kind, what it holds and its subpaths
  readonly packages: string;

  // the table of every edge that lists what a package may import
  readonly edges: string;
}

// The package map of the code layout doc, from each package's own files and the edges of the lint
// config, so the doc can't drift from what lint checks. Each table is aligned as oxfmt aligns it.
export function renderPackageMap(
  packages: readonly WorkspacePackage[],
  importZones: ImportZonesOptions,
): PackageMap {
  const groups = Object.keys(folderKinds);

  const sorted = packages.toSorted(
    (left, right) =>
      groups.indexOf(left.group) - groups.indexOf(right.group) ||
      left.kind.localeCompare(right.kind) ||
      left.folder.localeCompare(right.folder),
  );

  return {
    packages: renderTable(
      ['Package', 'Kind', 'Holds', 'Subpaths beside `.`'],
      sorted.map((workspacePackage) => [
        `\`${workspacePackage.folder}\``,
        workspacePackage.kind,
        workspacePackage.description ?? '',
        (workspacePackage.exportKeys ?? [])
          .filter((key) => key !== '.')
          .map((key) => `\`${key}\``)
          .join(', '),
      ]),
    ),
    edges: renderTable(
      ['Edge', 'Files in', 'May import'],
      (importZones.edges ?? [])
        .filter((edge) => edge.allow !== undefined)
        .map((edge) => [
          `\`${edge.name}\``,
          renderFolders(edge.from.flatMap((zone) => importZones.zones?.[zone] ?? [])),
          (edge.allow ?? []).join(', '),
        ]),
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

// The folders that a zone's globs hold, such as modules/kernel for modules/kernel{,/**}.
function renderFolders(globs: readonly string[]): string {
  return globs
    .map((glob) => `\`${glob.replace(/\{,\/\*\*\}$/u, '').replace(/\/\*\*$/u, '/')}\``)
    .join(', ');
}
