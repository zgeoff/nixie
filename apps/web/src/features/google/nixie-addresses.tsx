import { CopyValue } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { GoogleSetup } from './types.ts';

export interface NixieAddressesProps {
  readonly setup: GoogleSetup;
}

// The two addresses that your Google client has to hold. Nothing shows while nixie has no web address.
export function NixieAddresses(props: NixieAddressesProps): ReactNode {
  const setup = props.setup;

  return (
    <>
      {setup.returnURL === null ? null : (
        <CopyValue label="Return address" value={setup.returnURL} />
      )}
      {setup.origin === null ? null : <CopyValue label="Web origin" value={setup.origin} />}
    </>
  );
}
