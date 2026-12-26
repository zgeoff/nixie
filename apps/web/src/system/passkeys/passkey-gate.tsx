import type { ReactNode } from 'react';
import { useState, useSyncExternalStore } from 'react';
import { AddPasskeyDialog } from './add-passkey-dialog.tsx';
import type { PasskeyDesk } from './create-passkey-desk.ts';

export interface PasskeyGateProps {
  readonly desk: PasskeyDesk;

  // whether you signed this browser in just now, on this page
  readonly isNewlySignedIn: boolean;
}

// Shows the page that adds a passkey, when a press waits for one and once after a new sign-in.
export function PasskeyGate(props: PasskeyGateProps): ReactNode {
  const asked = useSyncExternalStore(props.desk.subscribe, props.desk.getAsked);
  const [isOffering, setOffering] = useState(props.isNewlySignedIn);

  if (asked !== null) {
    return (
      <AddPasskeyDialog
        asked="press"
        key="press"
        onEnd={(answer) => {
          setOffering(false);

          props.desk.settle(answer);
        }}
        typed={asked}
      />
    );
  }

  return isOffering ? (
    <AddPasskeyDialog
      asked="offer"
      key="offer"
      onEnd={() => {
        setOffering(false);
      }}
    />
  ) : null;
}
