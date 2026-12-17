import type { ReactNode } from 'react';
import { useState } from 'react';
import type { SourceOfferProps } from '../../system/modules/types.ts';
import { pickCodeRuns } from './pick-code-runs.ts';
import { RunForgetOffer } from './run-forget-offer.tsx';

// The offers to forget each code run a forgotten message came from, until the owner keeps it.
export function CodeRunOffers(props: SourceOfferProps): ReactNode {
  const [kept, setKept] = useState<readonly string[]>([]);

  return pickCodeRuns(props.sources)
    .filter((run) => !kept.includes(run))
    .map((run) => (
      <RunForgetOffer
        key={run}
        onClosed={() => {
          setKept((runs) => [...runs, run]);
        }}
        run={run}
      />
    ));
}
