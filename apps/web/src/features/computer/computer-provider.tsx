import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';

interface ComputerProviderProps {
  readonly children: ReactNode;
}

// Carries the banner's take-over to the Computer page, from whichever page the banner shows on.
export function ComputerProvider(props: ComputerProviderProps): ReactNode {
  const nixie = useNixieClient();
  const client = useQueryClient();
  const read = useQuery(buildOperationQuery(nixie, 'computer.read', {}));
  const isChecking = read.fetchStatus !== 'idle';
  const ask = read.isSuccess ? read.data.ask : null;
  const [accepted, setAccepted] = useState<typeof ask>(null);

  useEffect(() => {
    if (accepted !== ask) {
      setAccepted(null);
    }
  }, [ask, accepted]);

  const request = useMemo(
    () => ({
      reason: ask?.reason ?? null,
      isAsked: ask !== null && ask === accepted,
      isChecking,
      isCurrent: () => {
        const latest = client.getQueryState(
          buildOperationQuery(nixie, 'computer.read', {}).queryKey,
        );

        return (
          latest?.fetchStatus === 'idle' &&
          latest.status === 'success' &&
          latest.data?.ask === accepted
        );
      },
      ask: () => {
        setAccepted(ask);
      },
      clear: () => {
        setAccepted(null);
      },
    }),
    [ask, accepted, client, isChecking, nixie],
  );

  return <TakeOverRequestContext value={request}>{props.children}</TakeOverRequestContext>;
}
