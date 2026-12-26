import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { folderKinds } from './folder-kinds.ts';
import { reservedKinds } from './reserved-kinds.ts';
import type { WorkspaceGroup, WorkspacePackage } from './types.ts';

// The workspaces of the root package.json: verify/ itself, and each folder under another group that
// holds a package.json.
export async function readWorkspacePackages(root: string): Promise<WorkspacePackage[]> {
  const groups = Object.keys(folderKinds).filter(
    (group): group is WorkspaceGroup => group in folderKinds,
  );

  const found = await Promise.all(groups.map((group) => readGroup(root, group)));

  return found.flat();
}

async function readGroup(root: string, group: WorkspaceGroup): Promise<WorkspacePackage[]> {
  const entries = await readdir(join(root, group), { withFileTypes: true }).catch(() => []);

  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${group}/${entry.name}`);

  const packages = await Promise.all(
    [group, ...folders].map((folder) => readPackage(root, group, folder)),
  );

  return packages.filter((workspacePackage) => workspacePackage !== null);
}

async function readPackage(
  root: string,
  group: WorkspaceGroup,
  folder: string,
): Promise<WorkspacePackage | null> {
  const manifest = await readJSON(join(root, folder, 'package.json'));

  if (manifest === undefined) {
    return null;
  }

  const name = readString(manifest, 'name');
  const description = readString(manifest, 'description');
  const exportsMap = isRecord(manifest) ? manifest['exports'] : undefined;

  return {
    folder,
    group,
    kind: reservedKinds[folder] ?? folderKinds[group],
    name,
    description,
    exportKeys: isRecord(exportsMap) ? Object.keys(exportsMap) : null,
    dependencyNames: [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ].flatMap((key) => readKeys(manifest, key)),
  };
}

async function readJSON(path: string): Promise<unknown> {
  const file = Bun.file(path);

  const exists = await file.exists();

  if (!exists) {
    return undefined;
  }

  const text = await file.text();

  return Bun.JSONC.parse(text);
}

function readString(manifest: unknown, key: string): string | null {
  const value = isRecord(manifest) ? manifest[key] : undefined;

  return typeof value === 'string' ? value : null;
}

function readKeys(manifest: unknown, key: string): string[] {
  const value = isRecord(manifest) ? manifest[key] : undefined;

  return isRecord(value) ? Object.keys(value) : [];
}
