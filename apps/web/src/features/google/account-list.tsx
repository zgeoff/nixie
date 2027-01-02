import { Empty, List, Row, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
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
        <Empty>No account is connected yet.</Empty>
      ) : (
        <List aria-label="Google accounts">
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
        </List>
      )}
      {forgotten.length === 0 ? null : (
        <Section level={3} size="group" title="Forgotten accounts">
          <List aria-label="Forgotten accounts" density="compact">
            {forgotten.map((account, index) => (
              <Row
                facts={describeGoogleAnswer(account.googleAnswer)}
                key={index}
                title="nixie erased an account that you forgot."
              />
            ))}
          </List>
        </Section>
      )}
      {didForget ? <AfterForgetLines /> : null}
    </>
  );
}
