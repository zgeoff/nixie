import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';
import { ShownTime } from '../shell/shown-time.tsx';

export interface RefusedPlaceSentenceProps {
  readonly place: OutputOf<'kernel.status'>['refusedPlaces'][number];
}

export function RefusedPlaceSentence(props: RefusedPlaceSentenceProps): ReactNode {
  const place = props.place;

  return (
    <>
      <h3 className={pageStyles.subheading}>{place.origin}</h3>
      <p>{place.reason}</p>
      <p className={pageStyles.muted}>
        {place.work} · Since <ShownTime atMs={place.sinceMs} />
      </p>
    </>
  );
}
