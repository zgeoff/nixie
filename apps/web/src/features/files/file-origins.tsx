import type { ReactNode } from 'react';
import { InlineLink } from '../../system/links/inline-link.ts';
import type { FileOrigin } from './use-file-origins.ts';

export interface FileOriginsProps {
  readonly origins: readonly FileOrigin[];
}

// Where the file came from, with a line from each module that can say.
export function FileOrigins(props: FileOriginsProps): ReactNode {
  return props.origins.map((origin) => (
    <p key={origin.label}>
      {origin.label}
      {origin.to === undefined ? null : (
        <>
          {' '}
          <InlineLink to={origin.to} {...(origin.hash === undefined ? {} : { hash: origin.hash })}>
            {origin.area === undefined ? 'View source' : `View in ${origin.area}`}
          </InlineLink>
        </>
      )}
    </p>
  ));
}
