import { runRead } from '../../../system/act/run-read.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import type { NixieClient } from '../../../system/types.ts';
import { PUBLIC_THREAD_TYPE } from '../constants.ts';
import type { StandingHold } from './pick-standing-hold.ts';
import type { HoldState } from './types.ts';

// What a hold means for the thread. A pause of all of nixie stands after it let the thread through, so
// a resume of the thread that you pressed since tells that it was.
export async function readHoldState(
  nixie: NixieClient,
  hold: StandingHold,
  threadID: string,
): Promise<HoldState> {
  if (hold.on === 'thread') {
    return 'paused';
  }

  // The words that nixie describes the press with, which the search of the activity finds it by.
  const words = `Resume ${PUBLIC_THREAD_TYPE} ${threadID}.`;

  const presses = await readPresses(nixie, words, hold.sinceMs);

  const isResumed = presses.some(
    (press) => press.operation === 'kernel.resume' && press.summary?.sentence === words,
  );

  return isResumed ? 'none' : 'paused-by-nixie';
}

async function readPresses(
  nixie: NixieClient,
  query: string,
  fromMs: number,
): Promise<readonly ActionRecord[]> {
  const page = await runRead(nixie, 'kernel.activity', {
    query,
    fromMs,
    newestFirst: true,
    limit: 200,
  });

  return page.records.filter((record) => record.result === 'done');
}
