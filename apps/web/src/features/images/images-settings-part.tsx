import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ProfileForm } from './profile-form.tsx';
import { ProviderForm } from './provider-form.tsx';
import type { ImagesSettings } from './types.ts';

// Who draws, with what, and at what price.
export function ImagesSettingsPart(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));

  // A failed read leaves the forms there, with what you typed.
  return (
    <>
      {read.isError ? (
        <p role="alert">
          The drawing settings did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {read.data === undefined ? null : <SettingsDetails settings={read.data} />}
    </>
  );
}

const summary = css({ cursor: 'pointer', fontSize: 'lg', fontWeight: 'semibold' });
const body = css({ display: 'flex', flexDirection: 'column', gap: '4', paddingBlock: '3' });

interface SettingsDetailsProps {
  readonly settings: ImagesSettings;
}

function SettingsDetails(props: SettingsDetailsProps): ReactNode {
  const settings = props.settings;
  const hasProvider = settings.providers.some((provider) => provider.isConnected);

  // It opens by itself while no provider is connected. The first key you save leaves it open, because
  // you may have a second one to paste.
  const [isOpen, setIsOpen] = useState(!hasProvider);

  return (
    <details open={isOpen}>
      <summary
        className={summary}
        onClick={(event) => {
          // The browser would open it by itself, and this page then couldn't tell your press from its own.
          event.preventDefault();

          setIsOpen(!isOpen);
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
          shows each picture's cost at the price here, so keep the prices as your provider lists
          them. Leave a price empty when you don't know it. No price stops a drawing.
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
