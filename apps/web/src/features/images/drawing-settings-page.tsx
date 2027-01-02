import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Ground } from '../../system/design/ground/ground.tsx';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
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
        <BackLink to="/images" label="Images" />
      </div>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading drawing settings…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          The drawing settings did not load. {describeRequestError(read.error)}
          {read.data === undefined
            ? null
            : ' You can keep editing. Load the settings again before saving.'}{' '}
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

interface SettingsDetailsProps {
  readonly settings: ImagesSettings;
}

function SettingsDetails(props: SettingsDetailsProps): ReactNode {
  const settings = props.settings;
  const connected = settings.providers.filter((provider) => provider.isConnected).length;
  const profiles = Object.entries(settings.profiles);

  const missing = profiles.filter(
    ([, profile]) => !settings.providers.some((provider) => provider.id === profile.provider),
  );

  const [firstMissing] = missing;
  const missingProviders = [...new Set(missing.map(([, profile]) => profile.provider))];

  return (
    <>
      <section className={css({ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: '2' })}>
        <ListHeading title="Providers" detail={`${String(connected)} connected`} />
        {settings.providers.length === 0 ? (
          <p>You need a drawing provider in this installation of nixie.</p>
        ) : null}
        {settings.providers.length > 0 && connected === 0 ? (
          <p>
            The assistant can draw once you connect a provider with its API key. Each picture costs
            money there.
          </p>
        ) : null}
        <div>
          <Ground />
          {settings.providers.map((provider) => (
            <ProviderForm key={provider.id} provider={provider} />
          ))}
        </div>
      </section>
      {profiles.length > 0 || settings.providers.length > 0 ? (
        <section className={css({ paddingTop: '2' })}>
          <ModelPicker settings={settings} blocked={missing.length > 0} />
          {missing.length > 1 || (missing.length === 1 && settings.providers.length === 0) ? (
            <p role="alert">
              Restore {missingProviders.join(' and ')} in this installation of nixie before changing
              models.
            </p>
          ) : null}
          {firstMissing !== undefined && missing.length === 1 && settings.providers.length > 0 ? (
            <p role="alert">
              Choose a new provider for {firstMissing[0]} or restore {firstMissing[1].provider}{' '}
              before changing other models.
            </p>
          ) : null}
          {profiles.length === 0 ? (
            <p>Add your first model to choose what the assistant draws with.</p>
          ) : null}
          {profiles.map(([name, profile]) => (
            <ProfileForm
              key={`${name} ${JSON.stringify(profile)}`}
              missingProfiles={missing.length}
              name={name}
              profile={profile}
              settings={settings}
            />
          ))}
        </section>
      ) : null}
    </>
  );
}
