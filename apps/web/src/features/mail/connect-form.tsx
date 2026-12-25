import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ConnectFormProps {
  // the address that takes a new token, or left out to connect one
  readonly address?: string;
  readonly onClosed?: () => void;
}

const CONNECT_WORDS = {
  title: 'Connect a mailbox',
  asks: 'Give the assistant a mailbox of its own at Fastmail, and never yours. In that account, make an API token under Settings, Privacy & Security, that can read and send mail. nixie then reads the mail that arrives from now on.',
  button: 'Connect',
  pending: 'Connecting…',
  failed: 'The mailbox did not connect.',
} as const;

const REPLACE_WORDS = {
  title: 'Replace the token',
  asks: 'Make a new API token at Fastmail. The mailbox and its mail stay.',
  button: 'Save the token',
  pending: 'Saving…',
  failed: 'The token did not change.',
} as const;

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

// Takes the address of a mailbox and a token of it. The page drops the token once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const words = props.address === undefined ? CONNECT_WORDS : REPLACE_WORDS;
  const queryClient = useQueryClient();
  const press = usePress('mail.connect', props.address ?? null);
  const [address, setAddress] = useState(props.address ?? '');
  const [token, setToken] = useState('');

  const connect = useMutation({
    mutationFn: () => runOperation(press, { address: address.trim(), token: token.trim() }),
    onSuccess: () => {
      setToken('');
      props.onClosed?.();
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  return (
    <form
      aria-label={words.title}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate();
      }}
    >
      <p>{words.asks}</p>
      {props.address === undefined ? (
        <label className={field}>
          Address
          <input
            autoCapitalize="none"
            autoComplete="off"
            onChange={(event) => {
              setAddress(event.target.value);
            }}
            placeholder="nixie@example.org"
            spellCheck={false}
            type="email"
            value={address}
          />
        </label>
      ) : null}
      <label className={field}>
        API token
        <input
          autoComplete="off"
          onChange={(event) => {
            setToken(event.target.value);
          }}
          type="password"
          value={token}
        />
      </label>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={connect.isPending || address.trim() === '' || token.trim() === ''}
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
      <PressWait press={press} />
      {connect.isError ? (
        <p role="alert">{describePressError(words.failed, connect.error)}</p>
      ) : null}
    </form>
  );
}
