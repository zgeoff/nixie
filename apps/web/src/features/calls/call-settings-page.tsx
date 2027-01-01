import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DoNotDisturbSwitch } from './do-not-disturb-switch.tsx';
import { KeySection } from './key-section.tsx';
import { SettingsForm } from './settings-form.tsx';
import type { CallsRead } from './types.ts';

export function CallSettingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'calls.read', {}));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Call settings</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading your calls…</p> : null}
      {read.isError ? (
        <p role="alert">
          Your calls did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {read.data === undefined ? null : <LoadedSettings read={read.data} />}
    </main>
  );
}

interface LoadedSettingsProps {
  readonly read: CallsRead;
}

function LoadedSettings(props: LoadedSettingsProps): ReactNode {
  const read = props.read;
  const settings = read.settings;

  return (
    <>
      {read.isConnected ? (
        <>
          <DoNotDisturbSwitch settings={settings} />
          <p className={pageStyles.muted}>
            Next call · {settings.voice} · {settings.model}
            {settings.dollarsPerMinute === null
              ? null
              : ` · $${String(settings.dollarsPerMinute)} a minute`}
          </p>
          {settings.dollarsPerMinute === null ? (
            <p className={pageStyles.muted}>The cost of a call is unknown until you set one.</p>
          ) : null}
          <SettingsForm
            key={JSON.stringify({ ...settings, doNotDisturb: null })}
            settings={settings}
            voices={read.voices}
          />
        </>
      ) : null}
      <KeySection read={read} />
    </>
  );
}
