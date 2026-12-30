import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useSignOut } from '../../system/session/use-sign-out.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { DrawnScreen } from './drawn-screen.tsx';
import { FullscreenButton } from './fullscreen-button.tsx';
import { ScreenSwitch } from './screen-switch.tsx';
import { useRevealOnTouch } from './use-reveal-on-touch.ts';
import { useScreenFeed } from './use-screen-feed.ts';
import { useWakeLock } from './use-wake-lock.ts';

export interface FullScreenPageProps {
  // Leaves the screen for the rest of nixie, or null on a wall screen, which has nothing else.
  readonly onClose: (() => void) | null;
}

const fullWindow = css({ inset: '0', position: 'fixed' });

const controls = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  insetBlockEnd: '2',
  insetInlineEnd: '2',
  position: 'fixed',
  '& button': {
    backgroundColor: 'black',
    borderColor: 'white',
    borderWidth: '1px',
    color: 'white',
    cursor: 'pointer',
    fontSize: 'sm',
    minHeight: { base: '9', _touch: '11' },
    paddingBlock: '1',
    paddingInline: '3',
  },
});

// The screen over the whole window, for a wall and for a browser of yours. Its buttons show for a few
// seconds after a touch, also one inside a widget, and for as long as the last press failed.
export function FullScreenPage(props: FullScreenPageProps): ReactNode {
  const held = useScreenFeed();
  const connection = held.state.connection;
  const scene = held.state.scene;
  const leave = useSignOut();
  const signOut = useMutation({ mutationFn: leave });
  const [hasSwitchFailed, setSwitchFailed] = useState(false);
  const touch = useRevealOnTouch();

  useWakeLock(connection === 'open' && scene?.isOn === true);

  const signOutButton = (
    <button
      disabled={signOut.isPending}
      onClick={() => {
        signOut.mutate();
      }}
      type="button"
    >
      Sign out
    </button>
  );

  const closeButton =
    props.onClose === null ? null : (
      <button onClick={props.onClose} type="button">
        Close
      </button>
    );

  if (scene?.isOn !== true) {
    return (
      <main className={pageStyles.page}>
        <h1 className={pageStyles.heading}>{scene?.name ?? 'Screen'}</h1>
        {scene === null ? (
          <p role="status">
            {connection === 'refused' ? 'nixie refused this screen.' : 'Connecting to nixie…'}
          </p>
        ) : (
          <>
            <p>This screen is off, so the assistant can’t put anything on it.</p>
            <ScreenSwitch isOn={false} />
          </>
        )}
        <div className={pageStyles.confirmation}>
          <FullscreenButton />
          {closeButton}
          {signOutButton}
        </div>
        {signOut.isError ? (
          <p role="alert">This screen is still signed in. {describeRequestError(signOut.error)}</p>
        ) : null}
      </main>
    );
  }

  const isShown = touch.isRevealed || signOut.isError || hasSwitchFailed;

  return (
    <>
      <main aria-label="Screen" className={fullWindow}>
        <DrawnScreen feed={held.feed} onTouch={touch.reveal} scene={scene} />
      </main>
      <div className={controls} style={{ visibility: isShown ? 'visible' : 'hidden' }}>
        {signOut.isError ? (
          <p role="alert">This screen is still signed in. {describeRequestError(signOut.error)}</p>
        ) : null}
        {closeButton}
        <FullscreenButton />
        <ScreenSwitch className="" isOn onFailedChange={setSwitchFailed} />
        {signOutButton}
      </div>
    </>
  );
}
