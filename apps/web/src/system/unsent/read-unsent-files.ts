import { runFilesRequest } from './run-files-request.ts';

// The files kept under the ID, or none when the browser has cleared them or kept something else.
export async function readUnsentFiles(id: string): Promise<readonly File[]> {
  const kept: unknown = await runFilesRequest('readonly', (store) => store.get(id));

  return Array.isArray(kept) && kept.every((file) => file instanceof File) ? kept : [];
}
