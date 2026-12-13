import { readImageEntry } from '@heynixie/connectors/image';
import type { Log } from '@heynixie/log/records';
import type { RenderFile } from '@heynixie/wire/render';

// The file of each image that the screen shows, by the image's short ID. An image that is missing
// or that a forget removed has none.
export async function readPreviewImages(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  images: readonly string[],
) {
  const files = new Map<string, RenderFile>();

  const sources: number[] = [];
  const uuids: string[] = [];
  let hasPhoto = false;

  for (const image of new Set(images)) {
    const entry = await readImageEntry(log, image);

    if (entry.kind === 'ok') {
      sources.push(entry.row.sequence);
      uuids.push(entry.row.uuid);

      if (entry.row.source_seq !== null) {
        sources.push(entry.row.source_seq);
      }

      hasPhoto ||= entry.row.source === 'photo';

      files.set(image, {
        path: `images/${files.size}`,
        mediaType: entry.row.media_type,
        base64: Buffer.from(entry.bytes).toString('base64'),
      });
    }
  }

  return { files, sources, hasPhoto, uuids };
}
