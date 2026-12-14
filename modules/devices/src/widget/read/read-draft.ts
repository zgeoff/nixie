import type { ProjectStore, Snapshot } from '@heynixie/projects';
import { refuseProject } from '../refuse-project';
import { refuseWidget } from '../refuse-widget';
import { manifestSchema } from '../schema/manifest-schema';

export const manifestPath = 'widget.json';

export interface FileData {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mediaType: string;
}

export async function readDraft(projects: ProjectStore, snapshot: Snapshot) {
  const index = await readDraftIndex(projects, snapshot);

  if ('refusalCode' in index) {
    return index;
  }

  const files = new Map<string, FileData>();

  for (const item of index.entries) {
    const bytes = await projects.read(snapshot, { file: item.file });

    if ('error' in bytes) {
      return refuseWidget('UNAVAILABLE', `Cannot open ${item.path}.`);
    }

    files.set(item.path, { bytes, mediaType: item.mediaType });
  }

  return { ...index, files };
}

export async function readDraftIndex(projects: ProjectStore, snapshot: Snapshot) {
  const entries = await projects.list(snapshot, '');

  if ('error' in entries) {
    return refuseProject(entries);
  }

  const metadata = await projects.read(snapshot, { path: manifestPath });

  if ('error' in metadata) {
    return refuseProject(metadata);
  }

  const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(metadata)));

  return { manifest, entries: entries.filter((entry) => entry.path !== manifestPath) };
}
