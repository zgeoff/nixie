import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { match } from 'ts-pattern';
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
  const read = useQuery(buildOperationQuery(nixie, 'health.read', {}));
  const [lapse, setLapse] = useState<Lapse | null>(null);
  const answeredAtMs = read.dataUpdatedAt;

  // The last answer as this minute began, when a read went out. null for a minute that began hidden.
  const minuteStart = useRef<number | null>(0);

  // A browser that is offline holds the read back, and no try fails.
  const isFailing = read.isError || read.failureReason !== null || read.fetchStatus === 'paused';
  const why = lapse?.answeredAtMs === answeredAtMs ? lapse.why : null;

  if (isFailing && why !== 'unanswered') {
    setLapse({ answeredAtMs, why: 'unanswered' });
  }

  // No event says that a part changed.
  useEachMinute(() => {
    if (!nixie.page.isShown()) {
      minuteStart.current = null;

      setLapse({ answeredAtMs, why: 'hidden' });

      return;
    }

    if (minuteStart.current === answeredAtMs) {
      setLapse({ answeredAtMs, why: 'unanswered' });
    }

    minuteStart.current = answeredAtMs;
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
  return match<Lapse['why'] | null, ShownHealth>(held.why)
    .with('unanswered', () => ({ kind: 'unanswered', error: held.error }))
    .with('hidden', () => ({ kind: 'loading' }))
    .with(null, () =>
      held.report === undefined ? { kind: 'loading' } : { kind: 'read', report: held.report },
    )
    .exhaustive();
}
