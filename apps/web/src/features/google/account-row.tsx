import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectButton } from './connect-button.tsx';
import { ACCOUNT_SUBJECT_TYPE } from './constants.ts';
import { formatAccountState } from './format-account-state.ts';
import { PermissionList } from './permission-list.tsx';
import { TurnControl } from './turn-control.tsx';
import type { GoogleAccount } from './types.ts';

export interface AccountRowProps {
  readonly account: GoogleAccount;
  readonly onForgotten: () => void;
}

// One account: how it stands, what it may be used for, and what you can do with it.
export function AccountRow(props: AccountRowProps): ReactNode {
  const account = props.account;
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('google.list-accounts');
  const [isForgetting, setForgetting] = useState(false);

  return (
    <li aria-label={account.address} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <strong className={css({ textStyle: 'panelTitle' })}>{account.address}</strong>
        <span className={pageStyles.muted}>{account.shortID}</span>
      </div>
      <span>{formatAccountState(account, nixie.now())}</span>
      {account.endsAtMs === null ? null : (
        <span className={pageStyles.muted}>
          Its sign-in {account.endsAtMs <= nixie.now() ? 'ended' : 'ends'}{' '}
          <ShownTime atMs={account.endsAtMs} />.
        </span>
      )}
      {account.brokenSinceMs === null ? null : (
        <span className={pageStyles.muted}>
          It broke <ShownTime atMs={account.brokenSinceMs} />.
        </span>
      )}
      <span className={pageStyles.muted}>
        {account.lastWorkedAtMs === null ? (
          'nixie has no record of when it last worked.'
        ) : (
          <>
            It last worked <ShownTime atMs={account.lastWorkedAtMs} />.
          </>
        )}
      </span>
      <PermissionList permissions={account.permissions} />
      <div className={pageStyles.actions}>
        <ConnectButton
          input={{ accountID: account.accountID }}
          isDisabled={false}
          label="Sign in again"
        />
        <TurnControl account={account} key={account.isOn ? 'on' : 'off'} />
        {isForgetting ? null : (
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        )}
      </div>
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this account"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={() => {
            props.onForgotten();

            void queryClient.invalidateQueries({
              queryKey: buildOperationKey('google.list-accounts'),
            });
          }}
          question={`Forget ${account.address} for good? nixie asks Google to end its sign-in, and erases the account. Previously saved items stay.`}
          shownBy="google.list-accounts"
          subject={{ type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }}
        />
      ) : null}
    </li>
  );
}
