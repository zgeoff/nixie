import type { InputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';

export interface ConnectButtonProps {
  readonly label: string;

  // names the account to sign in to again, or nothing for a new one
  readonly input: InputOf<'google.connect'>;
  readonly isDisabled: boolean;
}

// Begins a sign-in and sends the browser to Google's own page. nixie asks for your passkey before
// you leave, because the return from Google takes no press of yours. The address of Google's page is a
// secret, so nixie keeps no copy of it.
export function ConnectButton(props: ConnectButtonProps): ReactNode {
  const press = usePress('google.connect', null, 'none');

  const connect = useMutation({
    mutationFn: async () => {
      const done = await runOperation(press, props.input);

      if (done.kind === 'ran') {
        globalThis.location.assign(done.value.authorizeURL);
      }
    },
  });

  return (
    <>
      <Pressable
        kind={props.input.accountID === undefined ? 'sky' : 'plain'}
        size={props.input.accountID === undefined ? 'medium' : 'small'}
        label={props.label}
        disabled={connect.isPending || props.isDisabled}
        onClick={() => {
          connect.mutate();
        }}
      />
      <PressWait press={press} />
      {connect.isError ? (
        <p role="alert">{describePressError('The sign-in did not start.', connect.error)}</p>
      ) : null}
    </>
  );
}
