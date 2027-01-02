import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { SignOutDialog } from '../../system/session/sign-out-dialog.tsx';
import { useSignOut } from '../../system/session/use-sign-out.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MESSAGE_PREFIX } from '../../system/unsent/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DrawnScreen } from './drawn-screen.tsx';
import { FullscreenButton } from './fullscreen-button.tsx';
import { ScreenConnection } from './screen-connection.tsx';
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
  padding: '3',
  borderRadius: 'panel',
  backgroundColor: 'bg.card',
  color: 'text',
  maxWidth: 'calc(100% - 1rem)',
  maxHeight: 'calc(100dvh - 1rem)',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  zIndex: '2',
});

// The screen over the whole window, for a wall and for a browser of yours. Its buttons show for a few
// seconds after a touch, also one inside a widget, and for as long as the last press failed.
export function FullScreenPage(props: FullScreenPageProps): ReactNode {
  const held = useScreenFeed();
  const connection = held.state.connection;
  const scene = held.state.scene;
  const leave = useSignOut();
  const nixie = useNixieClient();
  const [isAsking, setAsking] = useState(false);
  const signOut = useMutation({ mutationFn: leave });
  const [hasSwitchFailed, setSwitchFailed] = useState(false);
  const [hasFocus, setFocus] = useState(false);
  const touch = useRevealOnTouch();

  useWakeLock(connection === 'open' && scene?.isOn === true);

  const signOutButton = (
    <>
      <Pressable
        kind="plain"
        size="medium"
        label="Sign out"
        onClick={() => {
          signOut.reset();

          setAsking(true);
        }}
      />
      {isAsking ? (
        <SignOutDialog
          lost={nixie.storage.listKeys(MESSAGE_PREFIX).length}
          pending={signOut.isPending}
          onCancel={() => {
            signOut.reset();

            setAsking(false);
          }}
          onConfirm={() => {
            signOut.mutate();
          }}
        >
          {signOut.isError ? (
            <p role="alert">
              This screen is still signed in. {describeRequestError(signOut.error)}
            </p>
          ) : null}
        </SignOutDialog>
      ) : null}
    </>
  );

  const closeButton =
    props.onClose === null ? null : (
      <Pressable kind="sky" size="medium" onClick={props.onClose} label="Close" />
    );

  if (scene?.isOn !== true) {
    return (
      <main
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'safe center',
          gap: '4',
          minHeight: '100dvh',
          padding: '5',
          textAlign: 'center',
          overflowWrap: 'anywhere',
          backgroundColor: 'bg.page',
          color: 'text',
        })}
      >
        <h1 className={pageStyles.heading}>{scene?.name ?? 'Screen'}</h1>
        <ScreenConnection state={held.state} />
        {scene === null ? null : (
          <>
            <p>This screen is off, so the assistant can’t put anything on it.</p>
            <ScreenSwitch isOn={false} />
          </>
        )}
        <div
          className={css({ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '3' })}
        >
          <FullscreenButton />
          {closeButton}
          {signOutButton}
        </div>
      </main>
    );
  }

  const isShown = touch.isRevealed || hasFocus || isAsking || hasSwitchFailed;

  return (
    <>
      <main aria-label="Screen" className={fullWindow}>
        <ScreenConnection state={held.state} />
        <DrawnScreen feed={held.feed} onTouch={touch.reveal} scene={scene} />
      </main>
      <div
        className={controls}
        style={{ visibility: isShown ? 'visible' : 'hidden' }}
        onFocus={(event) => {
          setFocus(event.target.matches(':focus-visible'));
        }}
        onBlur={() => {
          setFocus(false);
        }}
      >
        {closeButton}
        <FullscreenButton />
        <ScreenSwitch isOn onFailedChange={setSwitchFailed} />
        {signOutButton}
      </div>
    </>
  );
}
