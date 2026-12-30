import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useSecretPress } from '../../system/act/use-secret-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ReturnAddress } from './return-address.tsx';
import type { ShownServer } from './types.ts';

export interface SignInControlProps {
  readonly server: ShownServer;
  readonly returnURL: string | null;
}

// Asks the server where to sign in, then opens that site in this tab. The site sends the browser back
// to nixie, which opens this page again.
export function SignInControl(props: SignInControlProps): ReactNode {
  const server = props.server;
  const find = usePress('mcp.find-sign-in', server);
  const begin = useSecretPress('mcp.sign-in');

  const signIn = useMutation({
    mutationFn: async () => {
      await runOperation(find, { server: server.name });

      const begun = await runForValue(begin, { server: server.name });

      globalThis.location.assign(begun.authorizeURL);
    },
  });

  return (
    <>
      {server.access === 'needs-sign-in' ? <ReturnAddress returnURL={props.returnURL} /> : null}
      <button
        className={pageStyles.button}
        disabled={signIn.isPending || signIn.isSuccess || props.returnURL === null}
        onClick={() => {
          signIn.mutate();
        }}
        type="button"
      >
        {pickLabel(server, signIn.isPending || signIn.isSuccess)}
      </button>
      <PressWait press={find} />
      <PressWait press={begin} />
      {signIn.isError ? (
        <p role="alert">{describePressError('The sign-in did not start.', signIn.error)}</p>
      ) : null}
    </>
  );
}

function pickLabel(server: ShownServer, isOpening: boolean): string {
  if (isOpening) {
    return 'Opening the sign-in site…';
  }

  return server.signIn?.isEnded === true || server.access === 'signed-in'
    ? 'Sign in again'
    : 'Sign in';
}
