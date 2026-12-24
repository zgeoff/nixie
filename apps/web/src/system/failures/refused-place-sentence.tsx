import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { ShownTime } from '../shell/shown-time.tsx';

export interface RefusedPlaceSentenceProps {
  readonly place: OutputOf<'kernel.status'>['refusedPlaces'][number];
}

export function RefusedPlaceSentence(props: RefusedPlaceSentenceProps): ReactNode {
  const place = props.place;

  return (
    <p>
      {place.work} has been kept from {place.origin} since <ShownTime atMs={place.sinceMs} />:{' '}
      {place.reason}.
    </p>
  );
}
