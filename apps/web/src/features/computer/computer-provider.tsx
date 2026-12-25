import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { TakeOverRequestContext } from './take-over-request-context.ts';

interface ComputerProviderProps {
  readonly children: ReactNode;
}

// Carries the banner's take-over to the Computer page, from whichever page the banner shows on.
export function ComputerProvider(props: ComputerProviderProps): ReactNode {
  const [isAsked, setAsked] = useState(false);

  const request = useMemo(
    () => ({
      isAsked,
      ask: () => {
        setAsked(true);
      },
      clear: () => {
        setAsked(false);
      },
    }),
    [isAsked],
  );

  return <TakeOverRequestContext value={request}>{props.children}</TakeOverRequestContext>;
}
