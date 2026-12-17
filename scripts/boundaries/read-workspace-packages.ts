import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { folderTags } from './folder-tags.ts';
import type { WorkspaceGroup, WorkspacePackage } from './types.ts';

// Each folder under modules/, libs/, adapters/, apps/, migration/ and testbeds/ that holds a
// package.json, as the root package.json's workspaces list them.
export async function readWorkspacePackages(root: string): Promise<WorkspacePackage[]> {
  const groups = Object.keys(folderTags).filter(
    (group): group is WorkspaceGroup => group in folderTags,
  );

  const found = await Promise.all(groups.map((group) => readGroup(root, group)));

  return found.flat();
}

async function readGroup(root: string, group: WorkspaceGroup): Promise<WorkspacePackage[]> {
  const entries = await readdir(join(root, group), { withFileTypes: true }).catch(() => []);

  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${group}/${entry.name}`);

  const packages = await Promise.all(folders.map((folder) => readPackage(root, group, folder)));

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

  const turbo = await readJSON(join(root, folder, 'turbo.json'));

  const name = readString(manifest, 'name');
  const description = readString(manifest, 'description');
  const exportsMap = isRecord(manifest) ? manifest['exports'] : undefined;
  const tags = isRecord(turbo) && Array.isArray(turbo['tags']) ? turbo['tags'] : null;

  return {
    folder,
    group,
    name,
    description,
    tags: tags === null ? null : tags.map(String),
    exportKeys: isRecord(exportsMap) ? Object.keys(exportsMap) : null,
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
