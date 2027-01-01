import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ConnectFormProps {
  // the number that takes a new key, or left out to connect one
  readonly number?: string;
  readonly onEdit?: () => void;
  readonly onClosed?: () => void;
}

const FIELDS = [
  { name: 'number', label: 'Phone number', placeholder: '+15550100002', type: 'tel' },
  { name: 'accountID', label: 'Account SID', placeholder: 'AC…', type: 'text' },
  { name: 'keyID', label: 'API key SID', placeholder: 'SK…', type: 'text' },
] as const;

const CONNECT_WORDS = {
  title: 'Connect a phone number',
  asks: 'Buy a Twilio number that can send and receive texts, then make an API key in the same account. The assistant will read new texts as soon as you connect.',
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
        props.onClosed?.();
      }
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  const isWhole = [...Object.values(draft), connect.secret].every((value) => value.trim() !== '');
  const canSave = !connect.isPending && isWhole && !hasOtherNumber;

  return (
    <form
      aria-label={words.title}
      className={pageStyles.stack}
      onChange={props.onEdit}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          props.number !== undefined &&
          props.onClosed !== undefined &&
          !connect.isPending
        ) {
          event.stopPropagation();
          props.onClosed();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();

        if (!canSave) {
          return;
        }

        connect.mutate({
          number: draft.number.trim(),
          accountID: draft.accountID.trim(),
          keyID: draft.keyID.trim(),
          keySecret: connect.secret.trim(),
        });
      }}
    >
      <h2 className={pageStyles.subheading}>{words.title}</h2>
      <p className={css({ textStyle: 'reason', maxWidth: '65ch' })}>{words.asks}</p>
      <div
        className={css({
          display: 'grid',
          gap: '4',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,18rem),1fr))',
        })}
      >
        {shown.map((one) => (
          <TextField
            key={one.name}
            label={one.label}
            autoFocus={props.number !== undefined && one.name === 'accountID'}
            hint={one.name === 'number' ? 'Include + and the country code.' : undefined}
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
        ))}
        <TextField
          label="API key secret"
          placeholder="Paste the API key secret"
          autoCapitalize="none"
          autoComplete="off"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          spellCheck={false}
          type="password"
          value={connect.secret}
        />
      </div>
      {hasOtherNumber ? (
        <p role="alert">
          Use the connected number {props.number} or cancel and disconnect it first.
        </p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={!canSave}
          label={connect.isPending ? words.pending : words.button}
        />
        {props.onClosed === undefined || props.number === undefined ? null : (
          <Pressable
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={connect.isPending}
            onClick={props.onClosed}
          />
        )}
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError(words.failed, connect.error)}</p>
      )}
    </form>
  );
}
