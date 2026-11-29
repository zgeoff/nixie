import type { ReactNode } from 'react';
import type { RebuildActivity } from '../conversation/build-activity';
import { formatRebuild } from '../conversation/format-rebuild';
import { markerRule } from './marker-rule';

export interface RebuildMarkerProps {
  readonly rebuild: RebuildActivity;
}

export function RebuildMarker(props: RebuildMarkerProps): ReactNode {
  return (
    <p aria-label="rebuild" className={markerRule} role="note">
      {formatRebuild(props.rebuild)}
    </p>
  );
}
