import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CodeSignIn } from './code-sign-in.tsx';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatPrices } from './format-prices.ts';
import { formatProviderState } from './format-provider-state.ts';
import { KeyForm } from './key-form.tsx';
import type { ShownProvider } from './types.ts';

export interface ProviderRowProps {
  readonly provider: ShownProvider;
}

// One provider: how it stands, how to connect it, and what it offers.
export function ProviderRow(props: ProviderRowProps): ReactNode {
  const provider = props.provider;

  return (
    <li aria-label={provider.name} className={pageStyles.row}>
      <span>{provider.name}</span>
      <span className={pageStyles.muted}>{formatProviderState(provider)}</span>
      <div className={pageStyles.stack}>
        {provider.connect === 'paste' ? <KeyForm provider={provider} /> : null}
        {provider.connect === 'code' ? <CodeSignIn provider={provider} /> : null}
        <DisconnectControl provider={provider} />
      </div>
      {provider.models.length === 0 ? null : (
        <details>
          <summary className={pageStyles.muted}>Models and prices</summary>
          {provider.pricesFrom === null ? null : (
            <p className={pageStyles.muted}>
              Prices as listed on {provider.pricesFrom}. The provider may have changed them since.
            </p>
          )}
          <ul className={pageStyles.list}>
            {provider.models.map((model) => (
              <li key={model.id}>
                {model.name} <span className={pageStyles.muted}>{formatPrices(model.prices)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
