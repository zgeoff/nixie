import { errorWordsStyles } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { CodeSignIn } from './code-sign-in.tsx';
import type { NewAccount, ShownConnection, ShownProvider } from './types.ts';

interface SignInStateProps {
  readonly provider: ShownProvider;
  readonly added: NewAccount;
  readonly account: ShownConnection | undefined;
  readonly isWaiting: boolean;
}

// How the sign-in of a new account goes, with its code while nixie waits for it.
export function SignInState(props: SignInStateProps): ReactNode {
  const added = props.added;
  const signIn = props.account?.signIn;

  if (!props.isWaiting) {
    return <p role="status">{added.label} is connected.</p>;
  }

  return signIn?.state === 'failed' ? (
    <p className={errorWordsStyles} role="alert">
      The sign-in did not finish. {signIn.reason}
    </p>
  ) : (
    <CodeSignIn
      account={props.account}
      connectionID={added.connectionID}
      provider={props.provider}
    />
  );
}
