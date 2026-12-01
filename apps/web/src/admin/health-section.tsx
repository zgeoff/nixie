import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { formatHealth } from './format-health';

const facts = css({ display: 'grid', gap: '1', gridTemplateColumns: 'max-content 1fr' });
const term = css({ color: 'textMuted' });

// What nixie reports of the parts that fix themselves or fail quietly. Reading it asks for nothing.
export function HealthSection(): ReactNode {
  const nixie = useNixieClient();
  const health = useQuery(nixie.queryUtils.admin.readHealth.queryOptions());

  if (health.isError) {
    return <p role="alert">The health did not load. Reload to try again.</p>;
  }

  if (!health.isSuccess) {
    return <p>Reading the health…</p>;
  }

  const text = formatHealth(health.data);

  return (
    <dl aria-label="Health" className={facts}>
      <dt className={term}>Model gateway</dt>
      <dd>{text.gateway}</dd>
      <dt className={term}>ChatGPT plan logins</dt>
      <dd>
        {text.planLogins.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </dd>
      <dt className={term}>Backup</dt>
      <dd>{text.backup}</dd>
    </dl>
  );
}
