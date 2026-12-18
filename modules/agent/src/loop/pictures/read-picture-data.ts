import type { ThreadFiles } from '@heynixie/files';
import type { PicturePlan } from './plan-pictures.ts';

// The base64 bytes of each picture the plan shows, by file ID. A file that is gone or won't open has
// none, so its marker stands alone.
export async function readPictureData(
  files: ThreadFiles | undefined,
  threadID: string,
  plan: PicturePlan,
): Promise<ReadonlyMap<string, string>> {
  const data = new Map<string, string>();

  if (files === undefined) {
    return data;
  }

  const fileIDs = new Set(
    [...plan.shown.values()].flatMap((pictures) => pictures.map((picture) => picture.fileID)),
  );

  for (const fileID of fileIDs) {
    const read = await files.readBytes(threadID, fileID);

    if (read.kind === 'read') {
      data.set(fileID, read.bytes.toBase64());
    }
  }

  return data;
}
