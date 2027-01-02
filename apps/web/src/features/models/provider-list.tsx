import { Badge, List, Row, Section } from '@heynixie/design-system';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { formatProviderFacts } from './format-provider-facts.ts';
import { ProviderPlug } from './provider-plug.tsx';
import type { ModelsRead } from './types.ts';

interface ProviderListProps {
  readonly models: Pick<ModelsRead, 'connections' | 'providers'>;
}

// The places that run models, each a link to what it offers.
export function ProviderList(props: ProviderListProps): ReactNode {
  return (
    <Section title="Providers">
      <List aria-label="Providers">
        {props.models.providers.map((provider) => (
          <Row
            aria-label={provider.name}
            facts={formatProviderFacts(provider)}
            key={provider.id}
            lead={<ProviderPlug accounts={props.models.connections} provider={provider} />}
            linkArea="row"
            mark={
              provider.connect === 'none' ? <Badge tone="plain">No account needed</Badge> : null
            }
            title={
              <Link search={{ provider: provider.id }} to="/model-providers">
                {provider.name}
              </Link>
            }
            titleLevel={3}
          />
        ))}
      </List>
    </Section>
  );
}
