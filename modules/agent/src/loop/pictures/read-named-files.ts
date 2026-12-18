import type { ThreadFiles } from '@heynixie/files';
import type { JsonObject } from '@heynixie/kernel';
import { readFileInfos } from './read-file-infos.ts';

// What a record keeps of the files a message or a result names.
export async function readNamedFiles(
  files: ThreadFiles | undefined,
  threadID: string,
  fileIDs: readonly string[] | undefined,
): Promise<readonly JsonObject[]> {
  const infos = await readFileInfos(files, threadID, fileIDs);

  return infos.map((info) => ({
    id: info.id,
    name: info.name,
    mediaType: info.mediaType,
    bytes: info.bytes,
    durationMs: info.durationMs,
  }));
}
