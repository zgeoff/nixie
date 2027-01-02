import { Inline, Pressable, Section, TextField } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';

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
      onSubmit={(event) => {
        event.preventDefault();

        if (canConnect) {
          connect.mutate({ address: address.trim(), token: connect.secret.trim() });
        }
      }}
    >
      <Section
        detail="Use a separate mailbox for nixie. Only new mail arrives here."
        title="Connect Fastmail"
      >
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
        <Inline>
          <Pressable
            disabled={!canConnect}
            kind="sky"
            label={connect.isPending ? 'Connecting…' : 'Connect'}
            size="medium"
            type="submit"
          />
        </Inline>
        <PressWait press={connect.press} />
        <PressError error={connect.error}>The mailbox did not connect.</PressError>
      </Section>
    </form>
  );
}
