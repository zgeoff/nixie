import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';

// The folders of the workspaces that bun.lock records; the root is the empty string.
export async function readLockFolders(root: string): Promise<string[]> {
  const text = await Bun.file(join(root, 'bun.lock')).text();

  const lock: unknown = Bun.JSONC.parse(text);
  const workspaces = isRecord(lock) ? lock['workspaces'] : undefined;

  return isRecord(workspaces) ? Object.keys(workspaces) : [];
}
