import {
  ErrorNote,
  Icon,
  Inline,
  Page,
  PageHeader,
  Pressable,
  Section,
  Wordmark,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { match } from 'ts-pattern';
import { PressLink } from '../../system/links/press-link.ts';
import { useMicrophoneAccess } from '../../system/microphone/use-microphone-access.ts';
import { BrowserControl } from './browser-control.tsx';
import { browserPush } from './browser-push.ts';
import { PermissionRow } from './permission-row.tsx';
import type { BrowserPush } from './types.ts';

interface PermissionsPageProps {
  readonly push: BrowserPush;
  readonly onContinue?: () => void;
}

export function PermissionsPage(props: PermissionsPageProps): ReactNode {
  const skip = useId();

  return (
    <Page aria-label="Device permissions" width="narrow">
      {props.onContinue === undefined ? null : <Wordmark size="small" />}
      <PageHeader title="Device permissions" />
      <PermissionControls push={props.push} />
      {props.onContinue === undefined ? (
        <QuietHoursLink />
      ) : (
        <>
          <p id={skip}>You can skip both and change them later.</p>
          <Inline>
            <Pressable
              label="Continue"
              aria-describedby={skip}
              size="large"
              kind="sky"
              onClick={props.onContinue}
            />
          </Inline>
        </>
      )}
    </Page>
  );
}

export function BrowserPermissions(): ReactNode {
  return (
    <Section title="Device permissions">
      <PermissionControls push={browserPush} />
      <QuietHoursLink />
    </Section>
  );
}

function PermissionControls(props: Pick<PermissionsPageProps, 'push'>): ReactNode {
  const microphone = useMicrophoneAccess();
  const [showSettings, setShowSettings] = useState(false);

  const status = match(microphone.access)
    .with('not-asked', () => 'Off')
    .with('on', () => 'Allowed')
    .with('unavailable', () => 'Unavailable')
    .with('unknown', () => 'Unknown')
    .with('refused', () => 'Not granted')
    .with('failed', () => 'Couldn’t start')
    .with('blocked', () => 'Blocked')
    .with('checking', () => 'Checking…')
    .with('asking', () => 'Waiting for your browser…')
    .exhaustive();

  const help = match(microphone.access)
    .with('checking', 'not-asked', 'asking', 'failed', () => null)
    .with(
      'unknown',
      'refused',
      () =>
        'This browser doesn’t report microphone access. Check or block it in site settings for nixie.',
    )
    .with('on', () =>
      showSettings
        ? 'To turn it off, open your browser’s site settings for nixie and block Microphone.'
        : 'To block access, use your browser’s site settings for nixie.',
    )
    .with(
      'blocked',
      () =>
        'Microphone blocked. Allow it in your browser’s site settings for nixie, then try again.',
    )
    .with('unavailable', () => 'Open nixie over HTTPS in a browser with microphone access.')
    .exhaustive();

  return (
    <div>
      <BrowserControl push={props.push} />
      <PermissionRow
        name="Microphone"
        icon={<Icon name="mic" size="24" />}
        status={status}
        description="Calls and voice typing."
        help={help}
        isUnknown={microphone.access === 'unknown' || microphone.access === 'refused'}
        isOn={microphone.access === 'on'}
        isDisabled={['checking', 'asking', 'unavailable'].includes(microphone.access)}
        onChange={() => {
          if (microphone.access === 'on') {
            setShowSettings(true);
          } else {
            setShowSettings(false);

            microphone.request();
          }
        }}
      >
        {microphone.access === 'failed' ? (
          <ErrorNote>Check your microphone and try again.</ErrorNote>
        ) : null}
      </PermissionRow>
    </div>
  );
}

function QuietHoursLink(): ReactNode {
  return (
    <Inline>
      <PressLink arrow kind="plain" label="Set quiet hours" size="small" to="/notices" />
    </Inline>
  );
}
