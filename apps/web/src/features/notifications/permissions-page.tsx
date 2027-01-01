import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Icon } from '../../system/design/icon/icon.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { Wordmark } from '../../system/design/wordmark/wordmark.tsx';
import { useMicrophoneAccess } from '../../system/microphone/use-microphone-access.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { BrowserControl } from './browser-control.tsx';
import { PermissionRow } from './permission-row.tsx';
import type { BrowserPush } from './types.ts';

const page = css({
  marginInline: 'auto',
  maxWidth: '2xl',
  width: 'full',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '4', md: '6' },
  _phone: {
    '& h1': { fontSize: 'clamp(28px, 9vw, 34px)' },
  },
});

interface PermissionsPageProps {
  readonly push: BrowserPush;
  readonly onContinue?: () => void;
}

export function PermissionsPage(props: PermissionsPageProps): ReactNode {
  const skip = useId();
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

  return (
    <main aria-label="Device permissions" className={page}>
      <div className={pageStyles.stack}>
        {props.onContinue === undefined ? null : <Wordmark size="small" />}
        <h1 className={pageStyles.heading}>Device permissions</h1>
        <p>Both permissions are optional and apply to this browser.</p>
        <div>
          <Ground />
          <BrowserControl push={props.push} />
          <PermissionRow
            name="Microphone"
            icon={<Icon name="mic" size="24" />}
            status={status}
            description="Talk on calls and use voice typing. When you grant access here, nixie briefly tests the microphone."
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
            {match(microphone.access)
              .with('checking', 'not-asked', 'asking', () => null)
              .with('unknown', 'refused', () => (
                <p>
                  This browser doesn’t report microphone access. Check or block it in site settings
                  for nixie.
                </p>
              ))
              .with('on', () =>
                showSettings ? (
                  <p>
                    To turn it off, open your browser’s site settings for nixie and block
                    Microphone.
                  </p>
                ) : (
                  <p>To block access, use your browser’s site settings for nixie.</p>
                ),
              )
              .with('blocked', () => (
                <p>
                  Microphone blocked. Allow it in your browser’s site settings for nixie, then try
                  again.
                </p>
              ))
              .with('failed', () => <p role="alert">Check your microphone and try again.</p>)
              .with('unavailable', () => (
                <p>Open nixie over HTTPS in a browser with microphone access.</p>
              ))
              .exhaustive()}
          </PermissionRow>
          <Ground />
        </div>
        {props.onContinue === undefined ? (
          <div className={pageStyles.rowHeader}>
            <p className={pageStyles.muted}>Quiet hours apply to all devices.</p>
            <Link className={pageStyles.sectionLink} to="/notices">
              Set quiet hours
            </Link>
          </div>
        ) : (
          <>
            <p id={skip} className={pageStyles.muted}>
              You can skip both. To change them later, open Permissions.
            </p>
            <Pressable
              type="button"
              label="Continue"
              aria-describedby={skip}
              size="large"
              kind="sky"
              onClick={props.onContinue}
            />
          </>
        )}
      </div>
    </main>
  );
}
