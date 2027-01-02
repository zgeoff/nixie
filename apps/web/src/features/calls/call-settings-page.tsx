import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DoNotDisturbSwitch } from './do-not-disturb-switch.tsx';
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
        </>
      ) : (
        <p>
          {read.unavailable?.message ??
            'Choose an account for live speech and allow it before you call.'}
        </p>
      )}
      <p className={pageStyles.muted}>
        During a call you send your voice, the agent’s persona and instructions, recent chat and
        tool results to {read.service} from {read.company} at {read.origin}. When you reconnect, you
        send recent chat again. If the agent has memory, you also share its index of memories,
        including system memories. A short memory may appear in full. The speech service also
        receives any memories the agent looks up.
      </p>
      <p>Call summaries use your conversation model. You can keep them off and still make calls.</p>
      <AccountControls purposes={['live-speech', 'call-summary']} />
      <SettingsForm
        key={JSON.stringify({ ...settings, doNotDisturb: null })}
        settings={settings}
        voices={read.voices}
      />
    </>
  );
}
