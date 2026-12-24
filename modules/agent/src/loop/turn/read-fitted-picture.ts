import type { FileRef, ThreadFiles, ThreadPicture } from '../../types.ts';
import { PICTURE_FIT } from '../constants.ts';
import { sendFileFailure } from './send-file-failure.ts';
import type { StepRun } from './types.ts';

// The copy that a request carries. One file that can't be read never stops the turn.
export async function readFittedPicture(
  run: StepRun,
  files: ThreadFiles,
  ref: FileRef,
): Promise<ThreadPicture> {
  try {
    return await files.readPicture(run.thread.threadID, ref.fileID, {
      ...PICTURE_FIT,
      ...(ref.region === undefined ? {} : { region: ref.region }),
    });
  } catch (error) {
    sendFileFailure(run, ref.fileID, error);

    return { kind: 'unreadable' };
  }
}
