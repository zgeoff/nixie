import type { Snapshot } from '@heynixie/projects';
import type { Bundle, WidgetContext } from '../types';
import { WidgetError } from '../widget-error';
import { readDraft } from './read-draft';

export async function readBundle(ctx: WidgetContext, snapshot: Snapshot): Promise<Bundle> {
  const draft = await readDraft(ctx.projects, snapshot);

  const entry = draft.manifest.entry ?? 'index.html';
  const page = draft.files.get(entry);

  if (!page) {
    throw new WidgetError('MISSING_ENTRY', `Missing entry file ${entry}.`);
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
