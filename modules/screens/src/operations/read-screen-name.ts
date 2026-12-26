import type { ScreensOptions, ScreensRead } from '../types.ts';

const UNNAMED = 'A screen with no name';

// The name that its session signed in with.
export async function readScreenName(
  tx: ScreensRead,
  options: Pick<ScreensOptions, 'readDeviceName'>,
  sessionID: string,
): Promise<string> {
  const name = await options.readDeviceName(tx.wired, sessionID);

  return name ?? UNNAMED;
}
