import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

interface ConnectFormProps {
  readonly isDisabled: boolean;
}

// Takes the address of a mailbox and a token of it. The page drops the token once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const queryClient = useQueryClient();
  const [address, setAddress] = useState('');

  const connect = useSecretSave('mail.connect', null, {
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  const canConnect =
    !props.isDisabled &&
    !connect.isPending &&
    address.trim() !== '' &&
    connect.secret.trim() !== '';

  return (
    <form
      aria-label="Connect a mailbox"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (canConnect) {
          connect.mutate({ address: address.trim(), token: connect.secret.trim() });
        }
      }}
    >
      <div>
        <h2 className={pageStyles.subheading}>Connect Fastmail</h2>
        <p className={pageStyles.muted}>
          Use a separate mailbox for nixie. Only new mail arrives here.
        </p>
      </div>
      <div className={pageStyles.stack}>
        <TextField
          label="Address"
          required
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
        <TextField
          label="API token"
          hint="In Fastmail, open Settings → Privacy & Security. Create a token with permission to read and send mail."
          required
          placeholder="Paste the Fastmail API token"
          autoComplete="off"
          id="mailbox-token"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          type="password"
          value={connect.secret}
        />
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={!canConnect}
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
