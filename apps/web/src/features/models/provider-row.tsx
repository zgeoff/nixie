import type { ReactNode } from 'react';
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
      <span>{provider.name}</span>
      <span className={pageStyles.muted}>{formatProviderState(provider)}</span>
      {provider.warning === null ? null : <p role="alert">{provider.warning}</p>}
      <div className={pageStyles.stack}>
        {provider.connect === 'paste' ? <KeyForm provider={provider} /> : null}
        {provider.connect === 'code' ? <CodeSignIn provider={provider} /> : null}
        <DisconnectControl provider={provider} />
      </div>
      {provider.models.length === 0 ? null : <OfferedModels provider={provider} />}
    </li>
  );
}
