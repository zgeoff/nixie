import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ModelPicker } from './model-picker.tsx';
import { ProfileForm } from './profile-form.tsx';
import { ProviderForm } from './provider-form.tsx';
import type { ImagesSettings } from './types.ts';

export function DrawingSettingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));

  // A failed read leaves the forms there, with what you typed.
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Drawing settings</h1>
        <Link className={pageStyles.link} to="/images">
          Images
        </Link>
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading drawing settings…</p> : null}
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
    </main>
  );
}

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

  return (
    <div className={body}>
      <h2 className={pageStyles.subheading}>Providers</h2>
      {hasProvider ? null : (
        <p>
          The assistant can draw once you connect a provider with its API key. Each picture costs
          money there.
        </p>
      )}
      {settings.providers.map((provider) => (
        <ProviderForm key={provider.id} provider={provider} />
      ))}
      <h2 className={pageStyles.subheading}>Models</h2>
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
  );
}
