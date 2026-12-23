import type { WiredRead } from '@heynixie/kernel';
import type { ThreadFileInfo, ThreadFiles } from '../../types.ts';
import { sendFileFailure } from './send-file-failure.ts';
import type { StepRun } from './types.ts';

export interface UnreadFile {
  readonly kind: 'missing' | 'damaged' | 'unreadable';
}

// What a file is, or why it can't be read. One file that can't be read never stops the turn.
export async function readFileInfo(
  run: StepRun,
  files: ThreadFiles,
  fileID: string,
  wired?: WiredRead,
): Promise<ThreadFileInfo | UnreadFile> {
  try {
    const info = await files.readInfo(run.thread.threadID, fileID, wired);

    return info ?? { kind: 'missing' };
  } catch (error) {
    sendFileFailure(run, fileID, error);

    return { kind: 'unreadable' };
  }
}
