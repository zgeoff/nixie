import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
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
    <li aria-label={provider.name} className={pageStyles.row}>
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
    </li>
  );
}
