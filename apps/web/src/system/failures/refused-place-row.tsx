import type { OutputOf } from '@heynixie/contract';
import { Row } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ShownTime } from '../shell/shown-time.tsx';

export interface RefusedPlaceRowProps {
  readonly place: OutputOf<'kernel.status'>['refusedPlaces'][number];
}

export function RefusedPlaceRow(props: RefusedPlaceRowProps): ReactNode {
  const place = props.place;

  return (
    <Row
      facts={
        <>
          {place.work} · Since <ShownTime atMs={place.sinceMs} />
        </>
      }
      title={place.origin}
      titleLevel={3}
    >
      <p>{place.reason}</p>
    </Row>
  );
}
