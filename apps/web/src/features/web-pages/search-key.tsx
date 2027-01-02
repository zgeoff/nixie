import { Empty, FactList, Inline, Notice, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { RemoveKeyDialog } from './remove-key-dialog.tsx';
import { SearchKeyDialog } from './search-key-dialog.tsx';
import type { Connection } from './types.ts';

interface SearchKeyProps {
  readonly connection: Connection;
}

// The saved key, and the buttons that change it. A key that changes elsewhere closes the question about
// removing the old one.
export function SearchKey(props: SearchKeyProps): ReactNode {
  const connection = props.connection;
  const provider = connection.provider;
  const [open, setOpen] = useState<'save' | Connection | null>(null);
  const isLost = connection.isConnected && connection.fingerprint === null;

  const close = () => {
    setOpen(null);
  };

  return (
    <>
      {isLost ? (
        <div role="alert">
          <Notice tone="pink">nixie can’t open its key for {provider}. Paste it again.</Notice>
        </div>
      ) : null}
      {connection.isConnected ? (
        <FactList
          facts={[
            { label: 'Provider', value: provider },
            { label: 'Key fingerprint', value: connection.fingerprint },
          ].filter((fact) => fact.value !== null)}
        />
      ) : (
        <Empty>Web search needs a {provider} key.</Empty>
      )}
      <Inline>
        <Pressable
          kind={connection.fingerprint === null ? 'sky' : 'plain'}
          label={connection.isConnected ? 'Replace the key' : 'Add a key'}
          onClick={() => {
            setOpen('save');
          }}
          size="medium"
        />
        {connection.isConnected ? (
          <Pressable
            aria-haspopup="dialog"
            kind="plain"
            label="Remove the key"
            onClick={() => {
              setOpen(connection);
            }}
            size="medium"
          />
        ) : null}
      </Inline>
      {open === 'save' ? <SearchKeyDialog connection={connection} onClose={close} /> : null}
      {open === connection ? <RemoveKeyDialog connection={connection} onClose={close} /> : null}
    </>
  );
}
