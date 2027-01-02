import { List, Row, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { namePurpose } from './name-purpose.ts';
import { OfferedModels } from './offered-models.tsx';
import type { ShownProvider } from './types.ts';

interface ProviderViewProps {
  readonly provider: ShownProvider;
}

// What a provider offers. A use whose models have no known size or price lists their names alone.
export function ProviderView(props: ProviderViewProps): ReactNode {
  const provider = props.provider;

  return (
    <>
      {provider.models.length === 0 ? null : <OfferedModels provider={provider} />}
      {provider.purposes
        .filter((use) => use.models.length > 0)
        .map((use) => (
          <Section key={use.id} title={namePurpose(use.id)}>
            <List aria-label={namePurpose(use.id)} density="compact">
              {use.models.map((model) => (
                <Row key={model} title={model} />
              ))}
            </List>
          </Section>
        ))}
    </>
  );
}
