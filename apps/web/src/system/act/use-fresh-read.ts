import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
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

// Why the answer that came at a time doesn't count: nixie went silent since, or it came before the page
// was last on screen.
interface Lapse {
  readonly answeredAtMs: number;
  readonly why: 'unanswered' | 'earlier';
}

const SILENT_AFTER_MS = 60_000;

// What nixie answers now, for a value that can change with no event, read again each minute while the
// page is on screen. A failed read keeps the last answer while it is tried again for minutes, so an
// answer stops counting at the first failed try, until a new one comes.
export function useFreshRead<Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
): FreshRead<OutputOf<Name>> {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, name, input));
  const answeredAtMs = read.dataUpdatedAt;
  const isFetching = read.isFetching;
  const [lapse, setLapse] = useState<Lapse>(() => ({ answeredAtMs, why: 'earlier' }));

  // A browser that is offline holds the read back, and no try fails.
  const isFailing = read.isError || read.failureReason !== null || read.fetchStatus === 'paused';
  const why = lapse.answeredAtMs === answeredAtMs ? lapse.why : null;

  if (isFailing && why !== 'unanswered') {
    setLapse({ answeredAtMs, why: 'unanswered' });
  }

  // A read can stay open with no answer and no failed try.
  useEffect(
    () =>
      isFetching
        ? nixie.startTimer(() => {
            setLapse({ answeredAtMs, why: 'unanswered' });
          }, SILENT_AFTER_MS)
        : undefined,
    [nixie, isFetching, answeredAtMs],
  );

  useEachMinute(() => {
    if (nixie.page.isShown()) {
      void read.refetch();
    } else {
      setLapse({ answeredAtMs, why: 'earlier' });
    }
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
    .with('earlier', () => ({ kind: 'loading' }))
    .with(null, () =>
      held.value === undefined ? { kind: 'loading' } : { kind: 'read', value: held.value },
    )
    .exhaustive();
}
