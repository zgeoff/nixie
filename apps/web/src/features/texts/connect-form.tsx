import { FieldGrid, FormDialog, TextField } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';

export interface ConnectFormProps {
  // the number that takes a new key, or left out to connect one
  readonly number?: string;
  readonly onClosed: () => void;
}

const FIELDS = [
  { name: 'number', label: 'Phone number', placeholder: '+15550100002', type: 'tel' },
  { name: 'accountID', label: 'Account SID', placeholder: 'AC…', type: 'text' },
  { name: 'keyID', label: 'API key SID', placeholder: 'SK…', type: 'text' },
] as const;

const CONNECT_WORDS = {
  title: 'Connect a phone number',
  button: 'Connect',
  pending: 'Connecting…',
  failed: 'The number did not connect.',
} as const;

const REPLACE_WORDS = {
  title: 'Replace the key',
  button: 'Save the key',
  pending: 'Saving…',
  failed: 'The key did not change.',
} as const;

const EMPTY = { number: '', accountID: '', keyID: '' };

// Takes the number and an API key of it. The page drops the secret once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const words = props.number === undefined ? CONNECT_WORDS : REPLACE_WORDS;
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState({ ...EMPTY, number: props.number ?? '' });
  const hasOtherNumber = props.number !== undefined && props.number !== draft.number.trim();

  const shown = FIELDS.filter(
    (one) => one.name !== 'number' || props.number === undefined || hasOtherNumber,
  );

  const connect = useSecretSave('texts.connect', props.number ?? null, {
    onSaved: (saved) => {
      if (FIELDS.every((one) => draft[one.name].trim() === saved[one.name])) {
        setDraft({ ...EMPTY, number: props.number ?? '' });

        props.onClosed();
      }
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  const isWhole = [...Object.values(draft), connect.secret].every((value) => value.trim() !== '');

  return (
    <FormDialog
      canSubmit={!connect.isPending && isWhole && !hasOtherNumber}
      heading={words.title}
      isPending={connect.isPending && connect.press.openSheet === null}
      onClose={props.onClosed}
      onSubmit={() => {
        connect.mutate({
          number: draft.number.trim(),
          accountID: draft.accountID.trim(),
          keyID: draft.keyID.trim(),
          keySecret: connect.secret.trim(),
        });
      }}
      status={
        <>
          {hasOtherNumber ? (
            <p role="alert">
              Use the connected number {props.number} or cancel and disconnect it first.
            </p>
          ) : null}
          <PressWait press={connect.press} />
          <PressError error={connect.error}>{words.failed}</PressError>
        </>
      }
      submitLabel={connect.isPending ? words.pending : words.button}
    >
      {props.number === undefined ? (
        <p>Use a text-enabled Twilio number and an API key from the same account.</p>
      ) : null}
      <FieldGrid>
        {shown.map((one, index) => (
          <TextField
            autoCapitalize="none"
            autoComplete="off"
            data-dialog-focus={index === 0 ? '' : undefined}
            hint={one.name === 'number' ? 'Include + and the country code.' : undefined}
            key={one.name}
            label={one.label}
            onChange={(event) => {
              setDraft({ ...draft, [one.name]: event.target.value });
            }}
            placeholder={one.placeholder}
            spellCheck={false}
            type={one.type}
            value={draft[one.name]}
          />
        ))}
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          label="API key secret"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          spellCheck={false}
          type="password"
          value={connect.secret}
        />
      </FieldGrid>
    </FormDialog>
  );
}
