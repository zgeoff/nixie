import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Icon } from '../../system/design/icon/icon.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
      <div className={css({ display: 'flex', alignItems: 'center', gap: '4' })}>
        {read.data === undefined ? null : <Handset read={read.data} />}
        <h1 className={pageStyles.heading}>Call settings</h1>
      </div>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading your calls…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          Your calls did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            kind="plain"
            size="medium"
            label="Load it again"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {read.data === undefined ? null : <LoadedSettings read={read.data} />}
    </main>
  );
}

interface LoadedSettingsProps {
  readonly read: CallsRead;
}

function Handset(props: LoadedSettingsProps): ReactNode {
  return (
    <span
      aria-hidden="true"
      className={css({
        display: 'grid',
        placeItems: 'center',
        width: '48px',
        height: '48px',
        flexShrink: 0,
        borderRadius: 'panelField',
        borderWidth: 'block',
        borderColor: 'border.block',
        backgroundColor: 'bright.sky',
        color: 'text.onBright',
        transform: 'rotate(-6deg)',
        '&[data-setup=true]': { backgroundColor: 'bright.pink' },
        '&[data-quiet=true]': {
          backgroundColor: 'bg.slip',
          color: 'text',
          transform: 'none',
          '& svg': { transform: 'rotate(135deg)' },
        },
      })}
      data-quiet={props.read.isConnected && props.read.settings.doNotDisturb}
      data-setup={!props.read.isConnected}
    >
      <Icon name="call" size="26" />
    </span>
  );
}

function LoadedSettings(props: LoadedSettingsProps): ReactNode {
  const read = props.read;
  const settings = read.settings;

  return (
    <>
      {read.isConnected ? (
        <>
          <div>
            <div
              className={css({
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingBlock: '3',
                '& label': { textStyle: 'menuPlace', cursor: 'pointer', marginBottom: '1' },
              })}
            >
              <div className={css({ flex: '1 1 18rem', minWidth: '0' })}>
                <h2 className={pageStyles.subheading}>Next call</h2>
                <p className={pageStyles.muted}>
                  {settings.voice}
                  {read.voices.includes(settings.voice) ? '' : ' (unavailable)'} on {settings.model}
                  {settings.dollarsPerMinute === null
                    ? null
                    : ` at $${String(settings.dollarsPerMinute)} a minute`}
                </p>
              </div>
              <DoNotDisturbSwitch settings={settings} />
            </div>
            <Ground />
          </div>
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
