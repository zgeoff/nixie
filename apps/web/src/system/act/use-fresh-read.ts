import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildOperationQuery } from './build-operation-query.ts';

type ShownRead<Value> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unanswered'; readonly error: Error | null }
  | { readonly kind: 'read'; readonly value: Value };

export interface FreshRead<Value> {
  readonly shown: ShownRead<Value>;
  readonly readAgain: () => void;
}

// Why the answer that came at a time no longer counts.
interface Lapse {
  readonly answeredAtMs: number;
  readonly why: 'unanswered' | 'hidden';
}

// What nixie answers now, for a value that can change with no event, read again each minute while the
// page is on screen. A read that fails is tried again for minutes, and keeps the last answer
// meanwhile, so an answer stops counting at the first failed try, until a new one comes.
export function useFreshRead<Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
): FreshRead<OutputOf<Name>> {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, name, input));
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
    shown: pickShown<OutputOf<Name>>({
      value: read.data,
      why: isFailing ? 'unanswered' : why,
      error: read.failureReason ?? read.error,
    }),
    readAgain: () => {
      void read.refetch();
    },
  };
}

interface HeldAnswer<Value> {
  readonly value: Value | undefined;
  readonly why: Lapse['why'] | null;
  readonly error: Error | null;
}

function pickShown<Value>(held: HeldAnswer<Value>): ShownRead<Value> {
  return match<Lapse['why'] | null, ShownRead<Value>>(held.why)
    .with('unanswered', () => ({ kind: 'unanswered', error: held.error }))
    .with('hidden', () => ({ kind: 'loading' }))
    .with(null, () =>
      held.value === undefined ? { kind: 'loading' } : { kind: 'read', value: held.value },
    )
    .exhaustive();
}
