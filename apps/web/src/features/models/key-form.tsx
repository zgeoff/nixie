import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { fieldStyles } from './field-styles.ts';
import type { ShownProvider } from './types.ts';

export interface KeyFormProps {
  readonly provider: ShownProvider;
}

// Takes a pasted key. The page drops it once nixie has it, and shows only its fingerprint.
export function KeyForm(props: KeyFormProps): ReactNode {
  const provider = props.provider;
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const [lastDay, setLastDay] = useState('');

  const close = () => {
    setOpen(false);
    setLastDay('');
  };

  const connect = useSecretSave('models.connect', provider, {
    onSaved: (saved) => {
      if (lastDay === (saved.lastDay ?? '')) {
        close();
      }
    },
    refresh: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('models.read') }),
  });

  if (!isOpen) {
    return (
      <button
        className={pageStyles.button}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        {provider.state === 'connected' ? 'Replace the key' : 'Connect'}
      </button>
    );
  }

  return (
    <form
      aria-label={`Connect ${provider.name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        connect.mutate({
          provider: provider.id,
          key: connect.secret,
          ...(lastDay === '' ? {} : { lastDay }),
        });
      }}
    >
      {provider.asks === null ? null : <p>{provider.asks}</p>}
      <div className={fieldStyles.pair}>
        <TextField
          label="Key"
          placeholder="Paste your key or token"
          autoComplete="off"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          type="password"
          value={connect.secret}
        />
        <TextField
          label="Last day it works, if it has one"
          onChange={(event) => {
            setLastDay(event.target.value);
          }}
          type="date"
          value={lastDay}
        />
      </div>
      {provider.isPlainHTTP ? <p role="note">Anyone on your network can read this key.</p> : null}
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={connect.isPending || connect.secret.trim() === ''}
          type="submit"
        >
          {connect.isPending ? 'Connecting…' : 'Save the key'}
        </button>
        <button
          className={pageStyles.button}
          disabled={connect.isPending}
          onClick={() => {
            close();

            connect.drop();
          }}
          type="button"
        >
          Cancel
        </button>
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
    </form>
  );
}
