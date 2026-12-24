import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ProfileForm } from './profile-form.tsx';
import { ProviderForm } from './provider-form.tsx';

const summary = css({ cursor: 'pointer', fontSize: 'lg', fontWeight: 'semibold' });
const body = css({ display: 'flex', flexDirection: 'column', gap: '4', paddingBlock: '3' });

// Who draws, with what, and at what price. It is open while no provider is connected, until you
// open or close it yourself.
export function ImagesSettingsPart(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));
  const [toggled, setToggled] = useState<boolean | null>(null);
  const settings = read.data;

  if (read.isError) {
    return <p role="alert">The drawing settings did not load. {describeCallError(read.error)}</p>;
  }

  if (settings === undefined) {
    return null;
  }

  const hasProvider = settings.providers.some((provider) => provider.isConnected);
  const isOpen = toggled ?? !hasProvider;

  return (
    <details open={isOpen}>
      <summary
        className={summary}
        onClick={(event) => {
          // The browser would open it by itself, and this page then couldn't tell your press from its own.
          event.preventDefault();

          setToggled(!isOpen);
        }}
      >
        Drawing settings
      </summary>
      <div className={body}>
        {hasProvider ? null : (
          <p>
            The assistant can draw once you connect a provider with its API key. Each picture costs
            money there.
          </p>
        )}
        {settings.providers.map((provider) => (
          <ProviderForm key={provider.id} provider={provider} />
        ))}
        <h3 className={pageStyles.subheading}>Profiles</h3>
        <p className={pageStyles.muted}>
          The assistant draws with the default profile, or with another when you ask it to. nixie
          counts each picture at the price here, so keep the prices as your provider lists them.
        </p>
        {Object.entries(settings.profiles).map(([name, profile]) => (
          <ProfileForm
            key={`${name} ${JSON.stringify(profile)}`}
            name={name}
            profile={profile}
            settings={settings}
          />
        ))}
      </div>
    </details>
  );
}
