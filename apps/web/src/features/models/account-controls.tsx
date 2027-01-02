import type { ReactNode } from 'react';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import type { AccountControlsProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AccountList } from './account-list.tsx';
import { ProviderRow } from './provider-row.tsx';
import { useAccountReads } from './use-account-reads.ts';

export function AccountControls(props: AccountControlsProps): ReactNode {
  const purposes = props.purposes;
  const read = useAccountReads();
  const models = read.data;

  const offered =
    models?.providers.filter((provider) =>
      provider.purposes.some((use) => purposes.includes(use.id)),
    ) ?? [];

  return (
    <>
      {read.isError ? <p role="alert">{describeRequestError(read.error)}</p> : null}
      {models === undefined ? null : (
        <>
          <AccountList models={models} purposes={purposes} />
          <Disclosure label="Connect an account">
            <ul className={pageStyles.stack}>
              {offered.map((provider) => (
                <ProviderRow key={provider.id} provider={provider} accounts={models.connections} />
              ))}
            </ul>
          </Disclosure>
        </>
      )}
    </>
  );
}
