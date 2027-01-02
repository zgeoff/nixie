import type { ReactNode } from 'react';
import { InlineLink } from '../../system/links/inline-link.ts';
import type { ShownConnection } from './types.ts';

interface AccountLinkProps {
  readonly account: Pick<ShownConnection, 'connectionID' | 'label'>;
}

export function AccountLink(props: AccountLinkProps): ReactNode {
  return (
    <InlineLink search={{ account: props.account.connectionID }} to="/model-providers">
      {props.account.label}
    </InlineLink>
  );
}
