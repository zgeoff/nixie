import type { ListedFile, ReadAct } from '../../system/modules/types.ts';

// The files among these that the assistant sent to you.
export async function markCodeFiles(
  files: readonly ListedFile[],
  read: ReadAct,
): Promise<ReadonlyMap<string, string>> {
  const answer = await read('code.read-sent', { fileIDs: files.map((file) => file.file) });

  return new Map(answer.sent.map((fileID) => [fileID, 'Sent to you']));
}
