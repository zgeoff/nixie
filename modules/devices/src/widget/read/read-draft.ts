import { ProjectError } from '@heynixie/projects';
import type { ProjectStore, Snapshot } from '@heynixie/projects';
import { manifestSchema } from '../schema/manifest-schema';
import { WidgetError } from '../widget-error';

export const manifestPath = 'widget.json';

export interface FileData {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mediaType: string;
}

export async function readDraft(projects: ProjectStore, snapshot: Snapshot) {
  const entries = await projects.list(snapshot, '');

  if ('error' in entries) {
    throw new ProjectError(entries);
  }

  const files = new Map<string, FileData>();

  const metadata = await projects.read(snapshot, { path: manifestPath });

  if ('error' in metadata) {
    throw new ProjectError(metadata);
  }

  const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(metadata)));

  for (const item of entries) {
    if (item.path === manifestPath) {
      continue;
    }

    const bytes = await projects.read(snapshot, { file: item.file });

    if ('error' in bytes) {
      throw new WidgetError('UNAVAILABLE', `Cannot open ${item.path}.`);
    }

    files.set(item.path, { bytes, mediaType: item.mediaType });
  }

  return { manifest, files, entries: entries.filter((entry) => entry.path !== manifestPath) };
}
