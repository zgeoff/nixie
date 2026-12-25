import type { OutputOf } from '@heynixie/contract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { runRead } from '../act/run-read.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { PRIVATE_WORDS_KEY } from './constants.ts';

export interface PrivateWords {
  // null until you open the words, and again once you or a forget closes them
  readonly opened: OutputOf<'kernel.result'> | null;
  readonly isOpening: boolean;
  readonly error: Error | null;
  readonly open: () => void;
  readonly close: () => void;
}

// The private words of one action. nixie notes each opening, so only a press reads them, and nothing
// reads them again by itself. Words opened on one drawing of a card close on the next.
export function usePrivateWords(actionID: string, drawing: string | null): PrivateWords {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const queryKey = [...PRIVATE_WORDS_KEY, actionID, drawing];

  // Taking the signal before the read starts lets a part that closes cancel it, so words that come
  // late never show in the next opening.
  const read = useQuery({
    queryKey,
    queryFn: async (context) => {
      const signal = context.signal;

      const words = await runRead(nixie, 'kernel.result', { actionID, showPrivate: true });

      signal.throwIfAborted();

      return words;
    },
    enabled: false,
    gcTime: 0,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  return {
    opened: read.data ?? null,
    isOpening: read.isFetching,
    error: read.error,
    open: () => {
      void read.refetch();
    },
    close: () => {
      void queryClient.resetQueries({ queryKey });
    },
  };
}
