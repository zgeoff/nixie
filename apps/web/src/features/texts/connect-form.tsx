import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ConnectFormProps {
  // the number that takes a new key, or left out to connect one
  readonly number?: string;
  readonly onClosed?: () => void;
}

const FIELDS = [
  { name: 'number', label: 'Phone number', placeholder: '+15550100002', type: 'tel' },
  { name: 'accountID', label: 'Account SID', placeholder: 'AC…', type: 'text' },
  { name: 'keyID', label: 'API key SID', placeholder: 'SK…', type: 'text' },
] as const;

const CONNECT_WORDS = {
  title: 'Connect a phone number',
  asks: 'Buy a number that can text at Twilio, and make an API key there. nixie then reads the texts that come to it from now on.',
  button: 'Connect',
  pending: 'Connecting…',
  failed: 'The number did not connect.',
} as const;

const REPLACE_WORDS = {
  title: 'Replace the key',
  asks: 'Make a new API key at Twilio. The number and its texts stay.',
  button: 'Save the key',
  pending: 'Saving…',
  failed: 'The key did not change.',
} as const;

const EMPTY = { number: '', accountID: '', keyID: '' };

const field = css({
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '1',
  '& input': {
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    maxWidth: 'md',
    padding: '2',
    width: 'full',
  },
});

// Takes the number and an API key of it. The page drops the secret once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const words = props.number === undefined ? CONNECT_WORDS : REPLACE_WORDS;
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState({ ...EMPTY, number: props.number ?? '' });
  const shown = FIELDS.filter((one) => one.name !== 'number' || props.number === undefined);

  const connect = useSecretSave('texts.connect', props.number ?? null, {
    onSaved: (saved) => {
      if (FIELDS.every((one) => draft[one.name].trim() === saved[one.name])) {
        setDraft({ ...EMPTY, number: props.number ?? '' });
        props.onClosed?.();
      }
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  const isWhole = [...Object.values(draft), connect.secret].every((value) => value.trim() !== '');

  return (
    <form
      aria-label={words.title}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        connect.mutate({
          number: draft.number.trim(),
          accountID: draft.accountID.trim(),
          keyID: draft.keyID.trim(),
          keySecret: connect.secret.trim(),
        });
      }}
    >
      <p>{words.asks}</p>
      {shown.map((one) => (
        <label className={field} key={one.name}>
          {one.label}
          <input
            autoCapitalize="none"
            autoComplete="off"
            onChange={(event) => {
              setDraft({ ...draft, [one.name]: event.target.value });
            }}
            placeholder={one.placeholder}
            spellCheck={false}
            type={one.type}
            value={draft[one.name]}
          />
        </label>
      ))}
      <label className={field}>
        API key secret
        <input
          autoCapitalize="none"
          autoComplete="off"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          spellCheck={false}
          type="password"
          value={connect.secret}
        />
      </label>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={connect.isPending || !isWhole}
          type="submit"
        >
          {connect.isPending ? words.pending : words.button}
        </button>
        {props.onClosed === undefined ? null : (
          <button
            className={pageStyles.button}
            disabled={connect.isPending}
            onClick={props.onClosed}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError(words.failed, connect.error)}</p>
      )}
    </form>
  );
}
