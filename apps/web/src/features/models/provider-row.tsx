import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { KeyForm } from './key-form.tsx';
import { namePurpose } from './name-purpose.ts';
import { OfferedModels } from './offered-models.tsx';
import type { ShownConnection, ShownProvider } from './types.ts';

interface ProviderRowProps {
  readonly provider: ShownProvider;
  readonly accounts: readonly ShownConnection[];
}

export function ProviderRow(props: ProviderRowProps): ReactNode {
  const provider = props.provider;
  const accounts = props.accounts;

  return (
    <li aria-label={provider.name} className={css({ listStyleType: 'none', minWidth: '0' })}>
      <SlippedCard variant="panel">
        <div
          className={css({
            display: 'grid',
            gap: '3',
            padding: '4',
            _phone: { padding: '3' },
            gridTemplateColumns: 'minmax(0,1fr)',
          })}
        >
          <div className={pageStyles.rowHeader}>
            <div>
              <h2 className={css({ textStyle: 'panelTitle' })}>{provider.name}</h2>
              <p className={pageStyles.muted}>
                {
                  {
                    none: 'Set up in this nixie',
                    paste: 'Use a key or token',
                    code: 'Sign in with a code',
                  }[provider.connect]
                }
              </p>
              <p>{provider.purposes.map((use) => namePurpose(use.id)).join(' · ')}</p>
            </div>
            {provider.connect === 'none' ? null : (
              <KeyForm provider={provider} accounts={accounts} />
            )}
          </div>
          {provider.models.length === 0 ? null : <OfferedModels provider={provider} />}
        </div>
      </SlippedCard>
    </li>
  );
}
