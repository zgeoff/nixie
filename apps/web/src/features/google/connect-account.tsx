import type { ReactNode } from 'react';
import { ConnectButton } from './connect-button.tsx';
import type { GoogleSetup } from './types.ts';

export interface ConnectAccountProps {
  readonly setup: GoogleSetup;
}

// Connects a new account. It takes a client and a web address first.
export function ConnectAccount(props: ConnectAccountProps): ReactNode {
  const setup = props.setup;

  return (
    <>
      <p>
        Sign in on Google's page, and leave every permission on. Google may first say that it hasn't
        verified the app, which is the one you made.
      </p>
      <ConnectButton
        input={{}}
        isDisabled={setup.clientID === null || setup.returnURL === null}
        label="Connect a Google account"
        shown={setup}
      />
    </>
  );
}
