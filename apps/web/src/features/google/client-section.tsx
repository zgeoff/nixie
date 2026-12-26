import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ConnectAccount } from './connect-account.tsx';
import { NixieAddresses } from './nixie-addresses.tsx';
import { RemoveClientControl } from './remove-client-control.tsx';
import type { GoogleSetup } from './types.ts';

export interface ClientSectionProps {
  readonly setup: GoogleSetup;
  readonly clientID: string;
}

// The client that is set, with the addresses that Google checks it against.
export function ClientSection(props: ClientSectionProps): ReactNode {
  return (
    <div className={pageStyles.stack}>
      <p>nixie signs you in with the client {props.clientID}.</p>
      <ConnectAccount setup={props.setup} />
      <NixieAddresses setup={props.setup} />
      <RemoveClientControl setup={props.setup} />
    </div>
  );
}
