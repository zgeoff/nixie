import { CopyValue, Notice } from '@heynixie/design-system';
import type { ReactNode } from 'react';

export interface ReturnAddressProps {
  readonly returnURL: string | null;
}

// The address that the user adds to the client they register on a server, before they sign in.
export function ReturnAddress(props: ReturnAddressProps): ReactNode {
  return props.returnURL === null ? (
    <Notice tone="yellow">
      <p role="note">A sign-in needs nixie to have a web address of its own.</p>
    </Notice>
  ) : (
    <>
      <p>Register nixie as a public client on the server with this return address.</p>
      <CopyValue label="Return address" value={props.returnURL} />
    </>
  );
}
