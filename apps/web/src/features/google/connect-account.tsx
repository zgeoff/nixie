import { Inline, Note } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ConnectButton } from './connect-button.tsx';

export interface ConnectAccountProps {
  readonly canSignIn: boolean;
  readonly needsClient?: boolean;
}

// Connects a new account. It takes a client and a web address first.
export function ConnectAccount(props: ConnectAccountProps): ReactNode {
  return (
    <>
      <Note>
        {props.needsClient === true ? 'Save your client first. ' : null}
        Sign in on Google's page, and leave every permission on. Google may first say that it hasn't
        verified the app, which is the one you made.
      </Note>
      <Inline>
        <ConnectButton input={{}} isDisabled={!props.canSignIn} label="Connect a Google account" />
      </Inline>
    </>
  );
}
