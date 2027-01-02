import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ConnectButton } from './connect-button.tsx';

export interface ConnectAccountProps {
  readonly canSignIn: boolean;
  readonly isEditing?: boolean;
  readonly needsClient?: boolean;
}

// Connects a new account. It takes a client and a web address first.
export function ConnectAccount(props: ConnectAccountProps): ReactNode {
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        gap: '3',
        alignItems: 'center',
        paddingBlock: '2',
        '& > p:first-child': { flex: '1 1 21rem' },
      })}
    >
      <p className={pageStyles.muted}>
        {props.needsClient === true ? 'Save your client first. ' : null}
        {props.isEditing === true ? 'Save or cancel your client changes before signing in. ' : null}
        Sign in on Google's page, and leave every permission on. Google may first say that it hasn't
        verified the app, which is the one you made.
      </p>
      <ConnectButton input={{}} isDisabled={!props.canSignIn} label="Connect a Google account" />
    </div>
  );
}
