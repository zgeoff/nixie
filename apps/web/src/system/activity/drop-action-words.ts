import type { QueryClient } from '@tanstack/react-query';
import { readAgain } from '../act/read-again.ts';
import { HELD_ACTIONS_KEY } from './constants.ts';
import type { ActionRecord } from './types.ts';

// Takes the words off each record that a page holds, then reads the records again. A failed read so
// leaves no forgotten words, and each line keeps its place meanwhile. Answers whether the page now
// shows what nixie holds.
export async function dropActionWords(queryClient: QueryClient): Promise<boolean> {
  // a read in flight puts back what it found when it is cancelled, so it goes first
  await queryClient.cancelQueries({ queryKey: HELD_ACTIONS_KEY });

  queryClient.setQueriesData<readonly ActionRecord[]>({ queryKey: HELD_ACTIONS_KEY }, (records) =>
    records?.map((record) => ({ ...record, summary: null })),
  );

  return readAgain(queryClient, HELD_ACTIONS_KEY);
}
