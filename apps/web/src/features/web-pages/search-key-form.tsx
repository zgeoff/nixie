import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { Connection } from './types.ts';
import { useConnectionChange } from './use-connection-change.ts';

export interface SearchKeyFormProps {
  readonly connection: Connection;
}

// Takes a pasted key. The page drops it once nixie has it, and shows only its fingerprint.
export function SearchKeyForm(props: SearchKeyFormProps): ReactNode {
  const connection = props.connection;
  const [key, setKey] = useState('');

  const connect = useConnectionChange('web.connect', connection, () => {
    setKey('');
  });

  const label = connection.isConnected ? 'Replace the key' : 'Save the key';

  return (
    <form
      aria-label={`Key for ${connection.provider}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ key });
      }}
    >
      <div className={pageStyles.form}>
        <label htmlFor="web-search-key">Key</label>
        <input
          autoComplete="off"
          id="web-search-key"
          onChange={(event) => {
            setKey(event.target.value);
          }}
          type="password"
          value={key}
        />
        <button
          className={pageStyles.button}
          disabled={connect.isPending || key.trim() === ''}
          type="submit"
        >
          {connect.isPending ? 'Saving…' : label}
        </button>
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
    </form>
  );
}
