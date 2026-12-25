import type { InputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ConnectButtonProps {
  readonly label: string;

  // names the account to sign in to again, or nothing for a new one
  readonly input: InputOf<'google.connect'>;

  // what the page shows of the account, or of the setup for a new one
  readonly shown: unknown;
  readonly isDisabled: boolean;
}

// Begins a sign-in and sends the browser to Google's own page. nixie asks for your passkey before
// you leave, because the return from Google takes no press of yours.
export function ConnectButton(props: ConnectButtonProps): ReactNode {
  const press = usePress('google.connect', props.shown);

  const connect = useMutation({
    mutationFn: () => runOperation(press, props.input),
    onSuccess: (done) => {
      if (done.kind === 'ran') {
        globalThis.location.assign(done.value.authorizeURL);
      }
    },
  });

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={connect.isPending || props.isDisabled}
        onClick={() => {
          connect.mutate();
        }}
        type="button"
      >
        {props.label}
      </button>
      <PressWait press={press} />
      {connect.isError ? (
        <p role="alert">{describePressError('The sign-in did not start.', connect.error)}</p>
      ) : null}
    </>
  );
}
