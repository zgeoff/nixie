import type { ReactNode } from 'react';
import { CopiedAddress } from './copied-address.tsx';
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
        <CopiedAddress address={setup.returnURL} label="Return address" />
      )}
      {setup.origin === null ? null : <CopiedAddress address={setup.origin} label="Web origin" />}
    </>
  );
}
