import { readPageContent } from './read-page-content';
import type { PageRequestSource } from './types';

export async function readWidgetAsset(source: PageRequestSource, ticket: string, path: string) {
  const opened = source.streams.tickets.read(ticket);

  if (opened?.kind !== 'frame') {
    return null;
  }

  const shown = await readPageContent(source, opened);

  if (shown?.content.kind !== 'html') {
    return null;
  }

  const file = shown.content.widget?.files.find((candidate) => candidate.path === path);

  if (file === undefined) {
    return null;
  }

  return { mediaType: file.mediaType, bytes: Uint8Array.fromBase64(file.base64) };
}
