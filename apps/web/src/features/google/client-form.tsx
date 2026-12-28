import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleRefresh } from './use-google-refresh.ts';

export interface ClientFormProps {
  readonly setup: GoogleSetup;
}

// Takes the client that you made in Google's console. The page drops the secret once nixie has it.
export function ClientForm(props: ClientFormProps): ReactNode {
  const [clientID, setClientID] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const refresh = useGoogleRefresh();

  const save = useSecretSave('google.set-client', props.setup, {
    onSaved: (saved) => {
      if (clientSecret.trim() === saved.clientSecret) {
        setClientSecret('');
      }
    },
    refresh,
  });

  return (
    <form
      aria-label="Your Google client"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ clientID: clientID.trim(), clientSecret: clientSecret.trim() });
      }}
    >
      <div className={pageStyles.form}>
        <label htmlFor="google-client-id">Client ID</label>
        <input
          autoComplete="off"
          id="google-client-id"
          onChange={(event) => {
            setClientID(event.target.value);
          }}
          value={clientID}
        />
      </div>
      <div className={pageStyles.form}>
        <label htmlFor="google-client-secret">Client secret</label>
        <input
          autoComplete="off"
          id="google-client-secret"
          onChange={(event) => {
            setClientSecret(event.target.value);
          }}
          type="password"
          value={clientSecret}
        />
      </div>
      <button
        className={pageStyles.button}
        disabled={save.isPending || clientID.trim() === '' || clientSecret.trim() === ''}
        type="submit"
      >
        {save.isPending ? 'Saving…' : 'Save the client'}
      </button>
      <PressWait press={save.press} />
      {save.error === null ? null : (
        <p role="alert">{describePressError('The client was not saved.', save.error)}</p>
      )}
    </form>
  );
}
