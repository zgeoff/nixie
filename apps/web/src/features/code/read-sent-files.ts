import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import type { ReadAct } from '../../system/modules/types.ts';

const UNMARKED_ENDINGS: ReadonlySet<string> = new Set(['unreachable', 'denied']);

// Which of the files a code run sent to you.
export async function readSentFiles(
  fileIDs: readonly string[],
  read: ReadAct,
): Promise<readonly string[]> {
  try {
    const listed = await read('code.read-sent', { fileIDs });

    return listed.sent;
  } catch (error) {
    // An app with no code feature has no such read, and a rule of the user's may deny it. The list
    // then shows no mark. Any other failure fails the page, because a missing mark would go unseen.
    if (error instanceof ActionFailureError && UNMARKED_ENDINGS.has(error.result.kind)) {
      return [];
    }

    throw error;
  }
}
