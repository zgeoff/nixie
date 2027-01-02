import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ReturnAddressProps {
  readonly returnURL: string | null;
}

// The address that the user adds to the client they register on a server, before they sign in.
export function ReturnAddress(props: ReturnAddressProps): ReactNode {
  return props.returnURL === null ? (
    <p role="note">A sign-in needs nixie to have a web address of its own.</p>
  ) : (
    <p className={pageStyles.muted}>
      Register nixie as a public client on the server with this return address.
      <code
        className={css({
          display: 'block',
          userSelect: 'all',
          color: 'text',
          paddingBlock: '2',
          overflowWrap: 'anywhere',
        })}
      >
        {props.returnURL}
      </code>
    </p>
  );
}
