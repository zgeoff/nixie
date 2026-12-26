import { runRead } from '../../../system/act/run-read.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { NixieClient } from '../../../system/types.ts';
import type { StandingHold } from './pick-standing-hold.ts';
import type { HoldState } from './types.ts';

// The words that nixie describes each press with, which the search of the activity finds it by.
const STOP_WORDS = 'Stop the conversation';
const RESUME_WORDS = `Resume threads.thread ${CONVERSATION_THREAD_ID}.`;

// What a hold means for the conversation. A stop holds the thread as a pause does, and a pause of all
// of nixie stands after it let the conversation through, so what you pressed since tells them apart.
export async function readHoldState(nixie: NixieClient, hold: StandingHold): Promise<HoldState> {
  if (hold.on === 'conversation') {
    const presses = await readPresses(nixie, STOP_WORDS, hold.sinceMs);

    return presses.some((press) => press.operation === 'conversation.stop') ? 'stopped' : 'paused';
  }

  const presses = await readPresses(nixie, RESUME_WORDS, hold.sinceMs);

  return presses.some(
    (press) => press.operation === 'kernel.resume' && press.summary?.sentence === RESUME_WORDS,
  )
    ? 'none'
    : 'paused-by-nixie';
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
