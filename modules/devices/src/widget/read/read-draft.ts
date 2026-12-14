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
  const entries = await projects.list(snapshot, '');

  if ('error' in entries) {
    return refuseProject(entries);
  }

  const files = new Map<string, FileData>();

  const metadata = await projects.read(snapshot, { path: manifestPath });

  if ('error' in metadata) {
    return refuseProject(metadata);
  }

  const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(metadata)));

  for (const item of entries) {
    if (item.path === manifestPath) {
      continue;
    }

    const bytes = await projects.read(snapshot, { file: item.file });

    if ('error' in bytes) {
      return refuseWidget('UNAVAILABLE', `Cannot open ${item.path}.`);
    }

    files.set(item.path, { bytes, mediaType: item.mediaType });
  }

  return { manifest, files, entries: entries.filter((entry) => entry.path !== manifestPath) };
}
