import { Badge, FactList, Inline, Pressable, Row } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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

export function AccountRow(props: AccountRowProps): ReactNode {
  const account = props.account;
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('google.list-accounts');
  const [isForgetting, setForgetting] = useState(false);
  const nowMs = nixie.now();

  const hasEnded =
    account.state === 'ended' || (account.endsAtMs !== null && account.endsAtMs <= nowMs);

  // one that works has no mark
  const mark = match({ isOn: account.isOn, hasEnded, state: account.state })
    .with({ isOn: false }, () => <Badge tone="plain">Off</Badge>)
    .with({ hasEnded: true }, () => <Badge tone="pink">Ended</Badge>)
    .with({ state: 'failing' }, () => <Badge tone="yellow">Retrying</Badge>)
    .otherwise(() => null);

  return (
    <Row
      aria-label={account.address}
      end={
        <>
          <ConnectButton
            input={{ accountID: account.accountID }}
            isDisabled={!props.canSignIn}
            label="Sign in again"
          />
          <TurnControl account={account} key={account.isOn ? 'on' : 'off'} />
        </>
      }
      facts={
        <>
          {account.state === 'working' && account.endsAtMs === null && account.isOn ? null : (
            <p>{formatAccountState(account, nowMs)}</p>
          )}
          {account.endsAtMs === null ? null : (
            <p>
              Its sign-in {account.endsAtMs <= nowMs ? 'ended' : 'ends'}{' '}
              <ShownTime atMs={account.endsAtMs} />.
            </p>
          )}
          {account.brokenSinceMs === null ? null : (
            <p>
              It broke <ShownTime atMs={account.brokenSinceMs} />.
            </p>
          )}
        </>
      }
      mark={mark}
      title={account.address}
      titleLevel={3}
    >
      <PermissionList permissions={account.permissions}>
        <FactList
          facts={[
            {
              label: 'Last worked',
              value:
                account.lastWorkedAtMs === null ? (
                  'No record'
                ) : (
                  <ShownTime atMs={account.lastWorkedAtMs} />
                ),
            },
            { label: 'Account ID', value: account.shortID },
          ]}
        />
        <Inline>
          <Pressable
            label="Forget"
            kind="pink"
            size="small"
            aria-haspopup="dialog"
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
          />
        </Inline>
      </PermissionList>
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
    </Row>
  );
}
