import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleAccount } from './types.ts';
import { useGoogleChange } from './use-google-change.ts';

export interface TurnControlProps {
  readonly account: GoogleAccount;
}

// Turns the account off, which keeps its sign-in, or on again. Give it a key that changes with isOn,
// so an error of one way never shows for the other.
export function TurnControl(props: TurnControlProps): ReactNode {
  const account = props.account;

  const words = account.isOn
    ? ({
        operation: 'google.turn-off',
        label: 'Turn off',
        lead: 'The account is still on.',
      } as const)
    : ({
        operation: 'google.turn-on',
        label: 'Turn on',
        lead: 'The account is still off.',
      } as const);

  const turn = useGoogleChange(words.operation, account, { accountID: account.accountID });

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={turn.isPending}
        onClick={() => {
          turn.mutate();
        }}
        type="button"
      >
        {words.label}
      </button>
      <PressWait press={turn.press} />
      {turn.error === null ? null : (
        <p role="alert">{describePressError(words.lead, turn.error)}</p>
      )}
    </>
  );
}
