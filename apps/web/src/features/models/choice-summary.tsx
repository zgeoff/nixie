import type { ReactNode } from 'react';
import { AccountLink } from './account-link.tsx';
import { findShownModel } from './find-shown-model.ts';
import type { ModelsRead, ShownChoice } from './types.ts';

interface ChoiceSummaryProps {
  readonly choice: ShownChoice;
  readonly models: Pick<ModelsRead, 'connections' | 'providers'>;
}

// A saved choice in words: the model, and the account it runs on as a link to it.
export function ChoiceSummary(props: ChoiceSummaryProps): ReactNode {
  const choice = props.choice;
  const models = props.models;
  const shown = findShownModel(models.providers, choice);
  const account = models.connections.find((item) => item.connectionID === choice.connectionID);
  const provider = models.providers.find((item) => item.id === choice.provider);

  return (
    <>
      <strong>{shown?.model.name ?? choice.model}</strong> ·{' '}
      {account === undefined ? null : (
        <>
          <AccountLink account={account} /> ·{' '}
        </>
      )}
      {account === undefined && provider?.connect !== 'none' ? 'no account · ' : null}
      {provider?.name ?? choice.provider}
    </>
  );
}
