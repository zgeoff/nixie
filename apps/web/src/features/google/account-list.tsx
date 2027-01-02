import type { ReactNode } from 'react';
import { useState } from 'react';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AccountRow } from './account-row.tsx';
import { describeGoogleAnswer } from './describe-google-answer.ts';
import type { GoogleAccounts } from './types.ts';

export interface AccountListProps {
  readonly canSignIn: boolean;
  readonly listed: GoogleAccounts;
}

// Each connected account, then what Google said of each one you forgot. nixie kept no address of
// those, so they have no name here.
export function AccountList(props: AccountListProps): ReactNode {
  const accounts = props.listed.accounts;
  const forgotten = props.listed.forgotten;
  const [didForget, setDidForget] = useState(false);

  return (
    <>
      {accounts.length === 0 ? (
        <p className={pageStyles.muted}>No account is connected yet.</p>
      ) : (
        <ul aria-label="Google accounts" className={pageStyles.list}>
          {accounts.map((account) => (
            <AccountRow
              account={account}
              canSignIn={props.canSignIn}
              key={account.accountID}
              onForgotten={() => {
                setDidForget(true);
              }}
            />
          ))}
        </ul>
      )}
      {forgotten.length === 0 ? null : (
        <>
          <h2 className={pageStyles.subheading}>Forgotten accounts</h2>
          <ul aria-label="Forgotten accounts" className={pageStyles.list}>
            {forgotten.map((account, index) => (
              <li className={pageStyles.row} key={index}>
                <span>nixie erased an account that you forgot.</span>
                <span className={pageStyles.muted}>
                  {describeGoogleAnswer(account.googleAnswer)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {didForget ? <AfterForgetLines /> : null}
    </>
  );
}
