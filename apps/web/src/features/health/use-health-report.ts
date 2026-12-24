import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useEachMinute } from '../../system/utils/use-each-minute.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { HealthRead } from './types.ts';

type ShownHealth =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unanswered'; readonly error: Error | null }
  | { readonly kind: 'read'; readonly report: HealthRead };

export interface HealthReport {
  readonly shown: ShownHealth;
  readonly readAgain: () => void;
}

// Why the answer that came at a time no longer counts.
interface Lapse {
  readonly answeredAtMs: number;
  readonly why: 'unanswered' | 'hidden';
}

// The report as nixie gives it now. A read that fails is tried again for minutes, and keeps the last
// answer meanwhile, so an answer stops counting at the first failed try, until a new one comes.
export function useHealthReport(): HealthReport {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const query = buildOperationQuery(nixie, 'health.read', {});
  const read = useQuery(query);
  const [lapse, setLapse] = useState<Lapse | null>(null);
  const answeredAtMs = read.dataUpdatedAt;

  // A browser that is offline holds the read back, and no try fails.
  const isFailing = read.isError || read.failureReason !== null || read.fetchStatus === 'paused';
  const why = lapse?.answeredAtMs === answeredAtMs ? lapse.why : null;

  if (isFailing && why !== 'unanswered') {
    setLapse({ answeredAtMs, why: 'unanswered' });
  }

  // No event says that a part changed.
  useEachMinute(() => {
    if (!nixie.page.isShown()) {
      setLapse({ answeredAtMs, why: 'hidden' });

      return;
    }

    if (queryClient.isFetching({ queryKey: query.queryKey }) > 0) {
      setLapse({ answeredAtMs, why: 'unanswered' });
    }

    void read.refetch();
  });

  return {
    shown: pickShown({
      report: read.data,
      why: isFailing ? 'unanswered' : why,
      error: read.failureReason ?? read.error,
    }),
    readAgain: () => {
      void read.refetch();
    },
  };
}

interface HeldAnswer {
  readonly report: HealthRead | undefined;
  readonly why: Lapse['why'] | null;
  readonly error: Error | null;
}

function pickShown(held: HeldAnswer): ShownHealth {
  if (held.why === 'unanswered') {
    return { kind: 'unanswered', error: held.error };
  }

  return held.report === undefined || held.why === 'hidden'
    ? { kind: 'loading' }
    : { kind: 'read', report: held.report };
}
