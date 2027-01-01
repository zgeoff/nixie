import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
  readonly canSignIn: boolean;
  readonly account: GoogleAccount;
  readonly onForgotten: () => void;
}

const status = css({
  textStyle: 'chip',
  flexShrink: 0,
  paddingInline: '10px',
  paddingBlock: '3px',
  borderRadius: 'block',
  backgroundColor: 'bright.sky',
  color: 'text.onBright',
  '&[data-state=Off]': { backgroundColor: 'bright.yellow' },
  '&[data-state=Ended], &[data-state=Retrying]': { backgroundColor: 'bright.pink' },
});

export function AccountRow(props: AccountRowProps): ReactNode {
  const account = props.account;
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('google.list-accounts');
  const [isForgetting, setForgetting] = useState(false);
  const nowMs = nixie.now();

  const hasEnded =
    account.state === 'ended' || (account.endsAtMs !== null && account.endsAtMs <= nowMs);

  const state = match({ isOn: account.isOn, hasEnded, state: account.state })
    .with({ isOn: false }, () => 'Off')
    .with({ hasEnded: true }, () => 'Ended')
    .with({ state: 'failing' }, () => 'Retrying')
    .otherwise(() => 'On');

  return (
    <li aria-label={account.address} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <div
          className={css({ display: 'flex', gap: '2', alignItems: 'baseline', flex: '1 1 14rem' })}
        >
          <span className={status} data-state={state}>
            {state}
          </span>
          <h3 className={css({ textStyle: 'panelTitle', minWidth: '0' })}>{account.address}</h3>
        </div>
        <div className={pageStyles.actions}>
          <ConnectButton
            input={{ accountID: account.accountID }}
            isDisabled={!props.canSignIn}
            label="Sign in again"
          />
          <TurnControl account={account} key={account.isOn ? 'on' : 'off'} />
        </div>
      </div>
      {account.state === 'working' && account.endsAtMs === null && account.isOn ? null : (
        <p>{formatAccountState(account, nowMs)}</p>
      )}
      {account.endsAtMs === null ? null : (
        <span className={pageStyles.muted}>
          Its sign-in {account.endsAtMs <= nowMs ? 'ended' : 'ends'}{' '}
          <ShownTime atMs={account.endsAtMs} />.
        </span>
      )}
      {account.brokenSinceMs === null ? null : (
        <span className={pageStyles.muted}>
          It broke <ShownTime atMs={account.brokenSinceMs} />.
        </span>
      )}
      <PermissionList permissions={account.permissions}>
        <div className={pageStyles.rowHeader}>
          <span className={pageStyles.muted}>
            {account.lastWorkedAtMs === null ? (
              'nixie has no record of when it last worked.'
            ) : (
              <>
                It last worked <ShownTime atMs={account.lastWorkedAtMs} />.
              </>
            )}
          </span>
          <span className={pageStyles.muted}>{account.shortID}</span>
          {isForgetting ? null : (
            <Pressable
              label="Forget"
              kind="plain"
              size="small"
              disabled={isCatchingUp}
              onClick={() => {
                setForgetting(true);
              }}
            />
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
      </PermissionList>
    </li>
  );
}
