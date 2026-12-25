import { field } from '@heynixie/kernel';
import { SCREEN_TYPE } from '../constants.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import { readScreenName } from './read-screen-name.ts';

export interface OnlineChange {
  readonly screenID: string;
  readonly sessionID: string;
  readonly isOnline: boolean;
}

// Tells whoever waits for it that a screen came online or went offline.
export async function writeOnline(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'fire' | 'options'>,
  change: OnlineChange,
): Promise<void> {
  const screen = await readScreenName(tx, parts.options, change.sessionID);

  const direction = change.isOnline ? 'online' : 'offline';

  await parts.fire(tx.wired, 'changed', {
    atMs: tx.nowMs,
    isMatch: (match) =>
      (match.screenID === undefined || match.screenID === change.screenID) &&
      (match.to === undefined || match.to === direction),
    message: {
      key: tx.newID(),
      value: {
        screenID: field.id(SCREEN_TYPE).parse(change.screenID),
        screen,
        isOnline: change.isOnline,
      },
      copies: [],
    },
  });
}
