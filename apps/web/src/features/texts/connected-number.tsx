import { Empty, FactList, Inline, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ConnectForm } from './connect-form.tsx';
import { DisconnectDialog } from './disconnect-dialog.tsx';

export interface ConnectedNumberProps {
  readonly number: string | null;
}

// The number the assistant texts with, its new key, and its end. A number that changes elsewhere
// closes the question about disconnecting the old one.
export function ConnectedNumber(props: ConnectedNumberProps): ReactNode {
  const number = props.number;
  const [open, setOpen] = useState<'key' | { readonly disconnect: string } | null>(null);

  const close = () => {
    setOpen(null);
  };

  // closed for good, so the same number coming back opens no old question
  if (typeof open === 'object' && open !== null && open.disconnect !== number) {
    close();
  }

  return (
    <>
      {number === null ? (
        <Empty>No number is connected.</Empty>
      ) : (
        <FactList
          facts={[
            { label: 'Phone number', value: number },
            { label: 'Provider', value: 'Twilio' },
          ]}
        />
      )}
      <Inline>
        <Pressable
          aria-haspopup="dialog"
          kind={number === null ? 'sky' : 'plain'}
          label={number === null ? 'Connect a number' : 'Replace the key'}
          onClick={() => {
            setOpen('key');
          }}
          size="medium"
        />
        {number === null ? null : (
          <Pressable
            aria-haspopup="dialog"
            kind="plain"
            label="Disconnect"
            onClick={() => {
              setOpen({ disconnect: number });
            }}
            size="medium"
          />
        )}
      </Inline>
      {open === 'key' ? (
        <ConnectForm onClosed={close} {...(number === null ? {} : { number })} />
      ) : null}
      {typeof open === 'object' && open !== null ? (
        <DisconnectDialog number={open.disconnect} onClose={close} />
      ) : null}
    </>
  );
}
