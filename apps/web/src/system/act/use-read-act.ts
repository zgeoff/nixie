import { CancelledError, useQueryClient } from '@tanstack/react-query';
import type { ReadAct } from '../modules/types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildOperationQuery } from './build-operation-query.ts';

// Reads for a module through the page's cache, so what the page read already goes out once.
export function useReadAct(): ReadAct {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  // The caller tries again. A retry in here would hide its first failure. A live event cancels a first
  // read to start it over, which is no failure, so it reads again at once.
  const read: ReadAct = async (name, input) => {
    try {
      return await queryClient.query({
        ...buildOperationQuery(nixie, name, input),
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
      });
    } catch (error) {
      if (error instanceof CancelledError) {
        return read(name, input);
      }

      throw error;
    }
  };

  return read;
}
