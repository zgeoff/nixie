import {
  Empty,
  List,
  Loading,
  Notice,
  Page,
  PageHeader,
  Pressable,
  Section,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { AccountsLink } from '../../system/modules/accounts-link.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MAX_PROFILES } from './constants.ts';
import { ModelPicker } from './model-picker.tsx';
import { ProfileDialog } from './profile-dialog.tsx';
import { ProfileRow } from './profile-row.tsx';
import type { ImagesSettings } from './types.ts';

// What the assistant draws with. A read that fails leaves an open dialog there, with what you typed.
export function DrawingSettingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));

  return (
    <Page>
      <PageHeader
        actions={<AccountsLink />}
        back={<BackLink label="Images" to="/images" />}
        title="Drawing settings"
      />
      {read.isPending ? <Loading>Loading drawing settings…</Loading> : null}
      <ReadProblem read={read}>The drawing settings did not load.</ReadProblem>
      {read.data === undefined ? null : <SettingsDetails settings={read.data} />}
    </Page>
  );
}

interface SettingsDetailsProps {
  readonly settings: ImagesSettings;
}

function SettingsDetails(props: SettingsDetailsProps): ReactNode {
  const settings = props.settings;
  const providers = settings.providers;
  const [open, setOpen] = useState<'catalogue' | 'manual' | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const profiles = Object.entries(settings.profiles);

  const missing = profiles.filter(
    ([, profile]) => !providers.some((provider) => provider.id === profile.provider),
  );

  const isBlocked = missing.length > 0;
  const accounts = [...new Set(profiles.flatMap(([, profile]) => profile.connectionID ?? []))];

  const close = () => {
    setOpen(null);
  };

  if (profiles.length === 0 && providers.length === 0) {
    return <Empty>This installation of nixie has no drawing provider.</Empty>;
  }

  return (
    <>
      <MissingProviders missing={missing} settings={settings} />
      {providers.length > 0 && !providers.some((provider) => provider.isConnected) ? (
        <Notice tone="pink">
          No account can draw yet. Connect one, then choose it for a model.
        </Notice>
      ) : null}
      <Section
        actions={
          providers.length > 0 ? (
            <Pressable
              disabled={isBlocked}
              icon="add"
              kind="sky"
              label="Add model"
              onClick={() => {
                setOpen('catalogue');
              }}
              ref={addRef}
              size="medium"
            />
          ) : null
        }
        detail={`${String(profiles.length)} of ${String(MAX_PROFILES)}. Prices are estimates for one picture. nixie shrinks pictures over 8 MiB.`}
        title="Models"
      >
        {profiles.length === 0 ? <Empty>The assistant has no model to draw with yet.</Empty> : null}
        <List aria-label="Models">
          {profiles.map(([name, profile]) => (
            <ProfileRow
              addRef={addRef}
              key={name}
              missingProfiles={missing.length}
              name={name}
              profile={profile}
              settings={settings}
            />
          ))}
        </List>
      </Section>
      {accounts.length === 0 ? null : (
        <Section title="Accounts">
          <div>
            {accounts.map((connectionID) => (
              <AccountControls account={{ connectionID }} key={connectionID} purpose="pictures" />
            ))}
          </div>
        </Section>
      )}
      {open === 'catalogue' && !isBlocked ? (
        <ModelPicker
          onClose={close}
          onManual={() => {
            setOpen('manual');
          }}
          settings={settings}
        />
      ) : null}
      {open === 'manual' && !isBlocked ? (
        <ProfileDialog
          name={null}
          onClose={close}
          profile={{ provider: providers[0]?.id ?? '', model: '' }}
          settings={settings}
        />
      ) : null}
    </>
  );
}

interface MissingProvidersProps {
  readonly settings: ImagesSettings;
  readonly missing: readonly (readonly [string, ImagesSettings['profiles'][string]])[];
}

// A change sends every profile, and nixie takes none with a provider it lacks. One can be repaired
// here. More than one needs its provider back.
function MissingProviders(props: MissingProvidersProps): ReactNode {
  const missing = props.missing;
  const [first] = missing;

  if (first === undefined) {
    return null;
  }

  const names = [...new Set(missing.map(([, profile]) => profile.provider))].join(' and ');

  return (
    <div role="alert">
      <Notice tone="pink">
        {missing.length === 1 && props.settings.providers.length > 0
          ? `Choose a new provider for ${first[0]}, or restore ${names}, before you change other models.`
          : `Restore ${names} in this installation of nixie before you change models.`}
      </Notice>
    </div>
  );
}
