import type { FileInfo, ThreadFiles } from '@heynixie/files';

// The files a thread may open among those named. Every other is left out, and so is every file while
// the agent has no files service.
export async function readFileInfos(
  files: ThreadFiles | undefined,
  threadID: string,
  fileIDs: readonly string[] | undefined,
): Promise<readonly FileInfo[]> {
  const infos: FileInfo[] = [];

  if (files === undefined) {
    return infos;
  }

  for (const fileID of fileIDs ?? []) {
    const info = await files.readInfo(threadID, fileID);

    if (info !== null) {
      infos.push(info);
    }
  }

  return infos;
}
