import type { ActionOrigin } from '@heynixie/kernel';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import type { ScreensOptions, ScreensRead } from '../types.ts';

// The screen of the browser or the tablet that acts, or null when its page never opened a connection.
export function readOwnScreen(
  tx: ScreensRead,
  options: Pick<ScreensOptions, 'pickSessionID'>,
  action: Pick<ActionOrigin, 'cause'>,
): Promise<ScreenRow | null> {
  const sessionID = options.pickSessionID(action.cause);

  return sessionID === null ? Promise.resolve(null) : readScreenRow(tx, { sessionID });
}
