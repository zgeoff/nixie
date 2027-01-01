import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CodeSignIn } from './code-sign-in.tsx';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatProviderState } from './format-provider-state.ts';
import { KeyForm } from './key-form.tsx';
import { OfferedModels } from './offered-models.tsx';
import type { ShownProvider } from './types.ts';

export interface ProviderRowProps {
  readonly provider: ShownProvider;
}

// One provider: how it stands, how to connect it, and what it offers.
export function ProviderRow(props: ProviderRowProps): ReactNode {
  const provider = props.provider;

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
            <div className={css({ flex: '1 1 10rem' })}>
              <h2
                className={css({
                  textStyle: 'panelTitle',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '2',
                })}
              >
                <span
                  aria-hidden="true"
                  className={css({
                    flexShrink: '0',
                    width: '16px',
                    height: '11px',
                    borderRadius: '5px',
                    borderWidth: '1.5px',
                    borderColor: 'border.slip',
                    backgroundColor: 'bg.slip',
                    '&[data-state=connected]': {
                      backgroundColor: 'bright.sky',
                      borderColor: 'border.block',
                    },
                    '&[data-state=ended], &[data-state=key-refused]': {
                      backgroundColor: 'bright.pink',
                      borderColor: 'border.block',
                    },
                  })}
                  data-state={provider.state}
                />
                {provider.name}
              </h2>
              <span className={pageStyles.muted}>{formatProviderState(provider)}</span>
              {provider.state === 'not-connected' && provider.connect !== 'none' ? (
                <p className={pageStyles.muted}>
                  {provider.connect === 'paste' ? 'Use a key or token' : 'Sign in with a code'}
                </p>
              ) : null}
            </div>
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '2',
                flexWrap: 'wrap',
                '&:empty': { display: 'none' },
                '&:has(> form, > [role=group])': { flexBasis: '100%' },
                '& > form': { width: 'full' },
              })}
            >
              {provider.connect === 'paste' ? <KeyForm provider={provider} /> : null}
              {provider.connect === 'code' ? <CodeSignIn provider={provider} /> : null}
              <DisconnectControl provider={provider} />
            </div>
          </div>
          {provider.models.length === 0 ? null : <OfferedModels provider={provider} />}
        </div>
      </SlippedCard>
    </li>
  );
}
