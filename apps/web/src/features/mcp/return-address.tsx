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
      Add this return address to the client that you register for nixie on the server:{' '}
      <code>{props.returnURL}</code>
    </p>
  );
}
