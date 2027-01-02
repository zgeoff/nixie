import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleRefresh } from './use-google-refresh.ts';

export interface ClientFormProps {
  readonly setup: GoogleSetup;
  readonly isClientInUse?: boolean;
  readonly hasConflict?: boolean;
  readonly onClose?: () => void;
  readonly onSaved?: () => void;
}

// Takes the client that you made in Google's console. The page drops the secret once nixie has it.
export function ClientForm(props: ClientFormProps): ReactNode {
  const [clientID, setClientID] = useState(props.setup.clientID ?? '');
  const refresh = useGoogleRefresh();

  const save = useSecretSave('google.set-client', props.setup, {
    refresh,
    onSaved: () => props.onSaved?.(),
  });

  const isDifferent = clientID.trim() !== props.setup.clientID;
  const isBlocked = props.isClientInUse === true && isDifferent;

  const canSave =
    props.hasConflict !== true &&
    !isBlocked &&
    !save.isPending &&
    clientID.trim() !== '' &&
    save.secret.trim() !== '';

  return (
    <form
      aria-label="Your Google client"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (canSave) {
          save.mutate({ clientID: clientID.trim(), clientSecret: save.secret.trim() });
        }
      }}
    >
      <TextField
        label="Client ID"
        placeholder="Paste the client ID from Google"
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        id="google-client-id"
        readOnly={(props.isClientInUse === true && !isDifferent) || save.isPending}
        {...(isBlocked
          ? { error: 'An account now uses the saved client. Keep its ID to update the secret.' }
          : {})}
        autoFocus={props.onClose !== undefined && props.isClientInUse !== true}
        onChange={(event) => {
          setClientID(event.target.value);
        }}
        value={clientID}
      />
      <TextField
        label="Client secret"
        placeholder="Paste the client secret"
        autoComplete="off"
        id="google-client-secret"
        readOnly={save.isPending}
        autoFocus={props.isClientInUse}
        onChange={(event) => {
          save.setSecret(event.target.value);
        }}
        type="password"
        value={save.secret}
      />
      {props.hasConflict === true ? (
        <p role="alert">
          The client changed while you were editing {props.setup.clientID}. Cancel this draft to see
          the current setup.
        </p>
      ) : null}
      {props.setup.clientID === null || props.hasConflict === true ? null : (
        <p>
          {isDifferent
            ? 'Saving replaces the current client and its secret.'
            : 'Saving replaces the secret for this client.'}
        </p>
      )}
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={!canSave}
          label={save.isPending ? 'Saving…' : 'Save the client'}
        />
        {props.onClose === undefined ? null : (
          <Pressable
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={save.isPending}
            onClick={() => {
              save.drop();
              props.onClose?.();
            }}
          />
        )}
      </div>
      <PressWait press={save.press} />
      {save.error === null ? null : (
        <p role="alert">{describePressError('The client was not saved.', save.error)}</p>
      )}
    </form>
  );
}
