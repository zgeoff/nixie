import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
  const refresh = useGoogleRefresh();
  const save = useSecretSave('google.set-client', props.setup, { refresh });

  return (
    <form
      aria-label="Your Google client"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ clientID: clientID.trim(), clientSecret: save.secret.trim() });
      }}
    >
      <div className={pageStyles.setting}>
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
      <div className={pageStyles.setting}>
        <label htmlFor="google-client-secret">Client secret</label>
        <input
          autoComplete="off"
          id="google-client-secret"
          onChange={(event) => {
            save.setSecret(event.target.value);
          }}
          type="password"
          value={save.secret}
        />
      </div>
      <Pressable
        kind="sky"
        size="medium"
        type="submit"
        disabled={save.isPending || clientID.trim() === '' || save.secret.trim() === ''}
        label={save.isPending ? 'Saving…' : 'Save the client'}
      />
      <PressWait press={save.press} />
      {save.error === null ? null : (
        <p role="alert">{describePressError('The client was not saved.', save.error)}</p>
      )}
    </form>
  );
}
