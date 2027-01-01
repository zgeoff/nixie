import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ModelPicker } from './model-picker.tsx';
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

const summary = css({
  cursor: 'pointer',
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
  paddingBlock: '12px',
  borderTopWidth: '1px',
  borderColor: 'border.hairline',
});

const body = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  '& > form': { borderBottomWidth: '1px', borderColor: 'border.hairline', paddingBlock: '12px' },
});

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
        <h3 className={pageStyles.subheading}>Models</h3>
        <p className={pageStyles.muted}>
          Choose which models the assistant can use. Star one for the default. Prices are estimates
          per picture in US dollars. Pictures over 8 MiB are reduced to fit the library.
        </p>
        {Object.entries(settings.profiles).map(([name, profile]) => (
          <ProfileForm
            key={`${name} ${JSON.stringify(profile)}`}
            name={name}
            profile={profile}
            settings={settings}
          />
        ))}
        <ModelPicker settings={settings} />
      </div>
    </details>
  );
}
