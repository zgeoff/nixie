import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { readAgain } from '../act/read-again.ts';
import { HELD_ACTIONS_KEY } from './constants.ts';
import type { ActionRecord } from './types.ts';

// Keep every other action visible while the page reads the erased one again.
// Cancel pending reads before they can restore old words.
export async function dropActionWords(
  queryClient: QueryClient,
  actionID: string,
  queryKey: QueryKey = HELD_ACTIONS_KEY,
): Promise<boolean> {
  const matching = queryClient
    .getQueriesData<readonly ActionRecord[]>({ queryKey })
    .filter(
      ([key, records]) =>
        records?.some((record) => record.id === actionID) === true ||
        queryClient.isFetching({ queryKey: key, exact: true }) > 0,
    );

  const reads = matching.map(async ([key]) => {
    await queryClient.cancelQueries({ queryKey: key, exact: true });

    queryClient.setQueryData<readonly ActionRecord[]>(key, (records) =>
      records?.map((record) => (record.id === actionID ? { ...record, summary: null } : record)),
    );

    return readAgain(queryClient, key);
  });

  const current = await Promise.all(reads);

  return current.every(Boolean);
}
