import type { AskedWait } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { readScreenName } from '../operations/read-screen-name.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensOptions, ScreensRead } from '../types.ts';
import type { SCREENS_OFFERS } from './screens-offers.ts';

// What a wait on a screen asks for, such as "the Hallway tablet goes offline". Null once its screen is
// removed.
export async function readMatchWords(
  tx: ScreensRead,
  options: Pick<ScreensOptions, 'readDeviceName'>,
  asked: AskedWait<typeof SCREENS_OFFERS>,
): Promise<string | null> {
  const screenID = asked.match.screenID;

  const change = match(asked.match.to)
    .with('online', () => 'comes online')
    .with('offline', () => 'goes offline')
    .with(undefined, () => 'comes online or goes offline')
    .exhaustive();

  if (screenID === undefined) {
    return `any screen ${change}`;
  }

  const row = await readScreenRow(tx, { screenID });

  if (row === null) {
    return null;
  }

  const name = await readScreenName(tx, options, row.session_id);

  return `the ${name} ${change}`;
}
