import type { ProjectStore, Snapshot } from '@heynixie/projects';
import { refuseWidget } from '../refuse-widget';
import type { Bundle, WidgetRefusal } from '../types';
import { readDraft } from './read-draft';

export async function readBundle(
  projects: ProjectStore,
  snapshot: Snapshot,
): Promise<Bundle | WidgetRefusal> {
  const draft = await readDraft(projects, snapshot);

  if ('refusalCode' in draft) {
    return draft;
  }

  const entry = draft.manifest.entry ?? 'index.html';
  const page = draft.files.get(entry);

  if (!page) {
    return refuseWidget('MISSING_ENTRY', `Missing entry file ${entry}.`);
  }

  const files = [...draft.files]
    .filter(([path]) => path !== entry)
    .map(([path, file]) => ({
      path,
      mediaType: file.mediaType,
      base64: Buffer.from(file.bytes).toString('base64'),
    }));

  return { manifest: draft.manifest, html: new TextDecoder().decode(page.bytes), files };
}
