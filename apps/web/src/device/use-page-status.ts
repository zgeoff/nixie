import type { ContractInputs } from '@heynixie/contract';
import { ignoreRejection } from '@zgeoff/std';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';

type Status = ContractInputs['devices']['pageStatus']['status'];

export function usePageStatus(page: string | undefined) {
  const client = useNixieClient().client;
  const report = useRef<((status: Status) => void) | undefined>(undefined);

  useLayoutEffect(() => {
    if (page === undefined) {
      return () => {};
    }

    const view = crypto.randomUUID();

    const state: { pending: Status | undefined; sending: boolean } = {
      pending: undefined,
      sending: false,
    };

    const flush = async (): Promise<void> => {
      state.sending = true;

      while (state.pending !== undefined) {
        const status = state.pending;

        state.pending = undefined;

        try {
          await client.devices.pageStatus({ page, view, status });
        } catch {
          // A disconnect drops this stream's reports. The next stream issues a new page ID.
        }
      }

      state.sending = false;
    };

    const send = (status: Status): void => {
      state.pending = status;

      if (!state.sending) {
        ignoreRejection(flush(), 'a lost status is replaced by the next one');
      }
    };

    report.current = send;

    return () => {
      report.current = undefined;

      send(null);
    };
  }, [client, page]);

  return useCallback((status: NonNullable<Status>) => {
    report.current?.(status);
  }, []);
}
