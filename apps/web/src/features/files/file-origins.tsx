import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { FileOrigin } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface FileOriginsProps {
  readonly origins: readonly FileOrigin[];
}

// Where the file came from, with a line from each module that can say.
export function FileOrigins(props: FileOriginsProps): ReactNode {
  return props.origins.length === 0 ? null : (
    <span className={pageStyles.muted}>
      {props.origins.map((origin, index) => (
        <span key={origin.label}>
          {index === 0 ? null : ' · '}
          {origin.to === undefined ? (
            origin.label
          ) : (
            <Link className={pageStyles.link} to={origin.to}>
              {origin.label}
            </Link>
          )}
        </span>
      ))}
    </span>
  );
}
