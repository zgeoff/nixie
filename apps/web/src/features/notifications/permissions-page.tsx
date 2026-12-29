import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { useMicrophoneAccess } from '../../system/microphone/use-microphone-access.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { BrowserControl } from './browser-control.tsx';
import { PermissionRow } from './permission-row.tsx';
import type { BrowserPush } from './types.ts';

const page = css({
  marginInline: 'auto',
  maxWidth: 'md',
  paddingInline: '5',
  paddingBlock: '8',
});

const next = css({
  backgroundColor: 'link',
  borderRadius: 'md',
  color: 'canvas',
  cursor: 'pointer',
  fontWeight: 'semibold',
  minHeight: '12',
  width: 'full',
});

interface PermissionsPageProps {
  readonly push: BrowserPush;
  readonly onContinue?: () => void;
}

export function PermissionsPage(props: PermissionsPageProps): ReactNode {
  const microphone = useMicrophoneAccess();
  const [showSettings, setShowSettings] = useState(false);

  return (
    <main aria-label="Device permissions" className={page}>
      <div className={pageStyles.stack}>
        <h1 className={pageStyles.heading}>Device permissions</h1>
        <p>Choose what nixie can use here. You can leave both off.</p>
        <div className={css({ borderTopWidth: '1px' })}>
          <BrowserControl push={props.push} />
          <PermissionRow
            name="Microphone"
            description="Talk on calls and use voice typing."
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
              .with('checking', 'not-asked', () => null)
              .with('unknown', 'refused', () => (
                <p>
                  This browser doesn’t report microphone access. Check or block it in site settings
                  for nixie.
                </p>
              ))
              .with('asking', () => <p>Waiting for your browser…</p>)
              .with('on', () =>
                showSettings ? (
                  <p>
                    To turn it off, open your browser’s site settings for nixie and block
                    Microphone.
                  </p>
                ) : null,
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
        </div>
        {props.onContinue === undefined ? null : (
          <>
            <p className={pageStyles.muted}>
              To change these later, open Permissions from the menu.
            </p>
            <button type="button" className={next} onClick={props.onContinue}>
              Continue
            </button>
          </>
        )}
      </div>
    </main>
  );
}
