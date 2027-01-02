import type { ReactNode } from 'react';
import type { AccountControlsProps } from '../../system/modules/types.ts';
import { AccountUse } from './account-use.tsx';
import { namePurpose } from './name-purpose.ts';
import { useAccountReads } from './use-account-reads.ts';

// The switch of one use, on the page of the feature that needs it. It names the account, because
// that page can show several.
export function AccountControls(props: AccountControlsProps): ReactNode {
  const models = useAccountReads().data;

  const connectionID =
    props.account === 'conversation'
      ? models?.conversation.choice?.connectionID
      : props.account.connectionID;

  const account = models?.connections.find((item) => item.connectionID === connectionID);
  const provider = models?.providers.find((item) => item.id === account?.provider);
  const use = provider?.purposes.find((item) => item.id === props.purpose);

  return account === undefined || use === undefined ? null : (
    <AccountUse
      account={account}
      isElsewhere
      label={`${namePurpose(use.id)} for ${account.label}`}
      use={use}
    />
  );
}
