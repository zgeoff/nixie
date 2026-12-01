import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { isFeatureOn } from '../features/is-feature-on';
import { useFeatures } from '../features/use-features';
import { css } from '../styled-system/css';
import { ConnectionSwitches } from './connection-switches';
import { HealthSection } from './health-section';
import { ModelKeysSection } from './model-keys-section';

const layout = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const section = css({ display: 'flex', flexDirection: 'column', gap: '3', marginTop: '6' });
const heading = css({ fontSize: 'lg', fontWeight: 'semibold' });
const link = css({ color: 'link', textDecoration: 'underline' });

// The controls that fix nixie's own state. A control that changes something asks for your passkey.
export function AdminPage(): ReactNode {
  const features = useFeatures();

  return (
    <main className={layout}>
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Admin</h1>
      <p>
        The controls for correcting nixie’s own state. Each control that changes something asks for
        your passkey.
      </p>
      <section aria-labelledby="admin-health" className={section}>
        <h2 className={heading} id="admin-health">
          Health
        </h2>
        <HealthSection />
      </section>
      <section aria-labelledby="admin-keys" className={section}>
        <h2 className={heading} id="admin-keys">
          Model keys
        </h2>
        <ModelKeysSection />
      </section>
      {isFeatureOn(features, 'google') ? (
        <section aria-labelledby="admin-connections" className={section}>
          <h2 className={heading} id="admin-connections">
            Connections
          </h2>
          <ConnectionSwitches />
        </section>
      ) : null}
      <section aria-labelledby="admin-pages" className={section}>
        <h2 className={heading} id="admin-pages">
          Pages that correct state in place
        </h2>
        <ul>
          {isFeatureOn(features, 'spend') ? (
            <li>
              <Link className={link} to="/spend">
                Spending
              </Link>
            </li>
          ) : null}
          <li>
            <Link className={link} to="/proposals">
              Proposals
            </Link>
          </li>
          <li>
            <Link className={link} to="/mandates">
              Mandates
            </Link>
          </li>
        </ul>
      </section>
    </main>
  );
}
