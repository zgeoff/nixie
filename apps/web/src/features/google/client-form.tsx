import { FormDialog, Inline, Notice, Pressable, Stack, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleRefresh } from './use-google-refresh.ts';

export interface ClientFormProps {
  readonly setup: GoogleSetup;
  readonly isClientInUse?: boolean;
  readonly hasConflict?: boolean;

  // opens the form in a dialog, which this closes; without it, the form stands in the page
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

  const submit = () => {
    if (canSave) {
      save.mutate({ clientID: clientID.trim(), clientSecret: save.secret.trim() });
    }
  };

  const submitLabel = save.isPending ? 'Saving…' : 'Save the client';
  const isIDKept = props.isClientInUse === true && !isDifferent;

  const fields = (
    <>
      <TextField
        label="Client ID"
        placeholder="Paste the client ID from Google"
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        data-dialog-focus={props.isClientInUse === true ? undefined : ''}
        id="google-client-id"
        readOnly={isIDKept || save.isPending}
        error={
          isBlocked
            ? 'An account now uses the saved client. Keep its ID to update the secret.'
            : undefined
        }
        onChange={(event) => {
          setClientID(event.target.value);
        }}
        value={clientID}
      />
      <TextField
        label="Client secret"
        placeholder="Paste the client secret"
        autoComplete="off"
        data-dialog-focus={props.isClientInUse === true ? '' : undefined}
        id="google-client-secret"
        readOnly={save.isPending}
        onChange={(event) => {
          save.setSecret(event.target.value);
        }}
        type="password"
        value={save.secret}
      />
      {props.hasConflict === true ? (
        <div role="alert">
          <Notice tone="pink">
            The client changed while you were editing {props.setup.clientID}. Cancel this draft to
            see the current setup.
          </Notice>
        </div>
      ) : null}
      {props.setup.clientID === null || props.hasConflict === true ? null : (
        <p>
          {isDifferent
            ? 'Saving replaces the current client and its secret.'
            : 'Saving replaces the secret for this client.'}
        </p>
      )}
    </>
  );

  const status = (
    <>
      <PressWait press={save.press} />
      <PressError error={save.error}>The client was not saved.</PressError>
    </>
  );

  const onClose = props.onClose;

  if (onClose !== undefined) {
    return (
      <FormDialog
        canSubmit={canSave}
        heading="Change your Google client"
        isPending={save.isPending && save.press.openSheet === null}
        onClose={() => {
          save.drop();

          onClose();
        }}
        onSubmit={submit}
        status={status}
        submitLabel={submitLabel}
      >
        {fields}
      </FormDialog>
    );
  }

  return (
    <form
      aria-label="Your Google client"
      onSubmit={(event) => {
        event.preventDefault();

        submit();
      }}
    >
      <Stack>
        {fields}
        <Inline>
          <Pressable
            kind="sky"
            size="medium"
            type="submit"
            disabled={!canSave}
            label={submitLabel}
          />
        </Inline>
        {status}
      </Stack>
    </form>
  );
}
