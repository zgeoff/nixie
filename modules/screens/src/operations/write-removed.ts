import { SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';

export async function writeRemoved(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'live'>,
  screenID: string,
): Promise<void> {
  await tx.append({ kind: SCREEN_KINDS.removed, subject: { type: SCREEN_TYPE, id: screenID } });

  tx.afterCommit(() => {
    parts.live.removeScreen(screenID);
  });
}
