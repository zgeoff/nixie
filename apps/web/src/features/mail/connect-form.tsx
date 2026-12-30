import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

// Takes the address of a mailbox and a token of it. The page drops the token once nixie has it.
export function ConnectForm(): ReactNode {
  const queryClient = useQueryClient();
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');

  const connect = useSecretSave('mail.connect', null, {
    onSaved: (saved) => {
      if (token.trim() === saved.token) {
        setToken('');
      }
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  return (
    <form
      aria-label="Connect a mailbox"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ address: address.trim(), token: token.trim() });
      }}
    >
      <p>
        Give the assistant a mailbox of its own at Fastmail, and never yours. In that account, make
        an API token under Settings, Privacy &amp; Security, that can read and send mail. nixie then
        reads the mail that arrives from now on.
      </p>
      <div className={pageStyles.form}>
        <div className={pageStyles.form}>
          <label htmlFor="mailbox-address">Address</label>
          <input
            autoCapitalize="none"
            autoComplete="off"
            id="mailbox-address"
            onChange={(event) => {
              setAddress(event.target.value);
            }}
            placeholder="nixie@example.org"
            spellCheck={false}
            type="email"
            value={address}
          />
        </div>
        <div className={pageStyles.form}>
          <label htmlFor="mailbox-token">API token</label>
          <input
            autoComplete="off"
            id="mailbox-token"
            onChange={(event) => {
              setToken(event.target.value);
            }}
            type="password"
            value={token}
          />
        </div>
        <button
          className={pageStyles.button}
          disabled={connect.isPending || address.trim() === '' || token.trim() === ''}
          type="submit"
        >
          {connect.isPending ? 'Connecting…' : 'Connect'}
        </button>
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The mailbox did not connect.', connect.error)}</p>
      )}
    </form>
  );
}
