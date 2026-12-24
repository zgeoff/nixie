import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatProviderLine } from './format-provider-line.ts';
import { isOutOfReach } from './is-out-of-reach.ts';
import { PageLink } from './page-link.tsx';

// How each model provider that you connected stands. Nothing in an app without them.
export function ProviderLines(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'models.read', {}));

  if (read.isPending || isOutOfReach(read.error)) {
    return null;
  }

  const lines = (read.data?.providers ?? []).flatMap((provider) => {
    const line = formatProviderLine(provider);

    return line === null ? [] : [{ id: provider.id, line }];
  });

  return (
    <section>
      <h2 className={pageStyles.subheading}>Model providers</h2>
      {read.isError ? (
        <p>The model providers did not load. {describeCallError(read.error)}</p>
      ) : null}
      {read.isSuccess && lines.length === 0 ? <p>No model provider is connected.</p> : null}
      <ul aria-label="Model providers">
        {lines.map((provider) => (
          <li key={provider.id}>{provider.line}</li>
        ))}
      </ul>
      <PageLink to="/models">See the models</PageLink>
    </section>
  );
}
