import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

// Takes the address of a mailbox and a token of it. The page drops the token once nixie has it.
export function ConnectForm(): ReactNode {
  const queryClient = useQueryClient();
  const [address, setAddress] = useState('');

  const connect = useSecretSave('mail.connect', null, {
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  return (
    <form
      aria-label="Connect a mailbox"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ address: address.trim(), token: connect.secret.trim() });
      }}
    >
      <p>
        Give the assistant a mailbox of its own at Fastmail, and never yours. In that account, make
        an API token under Settings, Privacy &amp; Security, that can read and send mail. nixie then
        reads the mail that arrives from now on.
      </p>
      <div className={pageStyles.stack}>
        <div className={pageStyles.setting}>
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
        <div className={pageStyles.setting}>
          <label htmlFor="mailbox-token">API token</label>
          <input
            autoComplete="off"
            id="mailbox-token"
            onChange={(event) => {
              connect.setSecret(event.target.value);
            }}
            type="password"
            value={connect.secret}
          />
        </div>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={connect.isPending || address.trim() === '' || connect.secret.trim() === ''}
          label={connect.isPending ? 'Connecting…' : 'Connect'}
        />
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The mailbox did not connect.', connect.error)}</p>
      )}
    </form>
  );
}
