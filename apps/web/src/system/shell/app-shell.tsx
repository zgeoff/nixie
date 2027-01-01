import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { Icon } from '../design/icon/icon.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { Wordmark } from '../design/wordmark/wordmark.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { FailureNotice } from '../failures/failure-notice.tsx';
import { LockNotice } from '../lock/lock-notice.tsx';
import { LockNow } from '../lock/lock-now.tsx';
import { ModuleNotices } from '../modules/module-notices.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { AccessDialog } from '../session/access-dialog.tsx';
import { RetryNotice } from '../session/retry-notice.tsx';
import { describeLostMessages } from '../unsent/describe-lost-messages.ts';
import { useUnsentMessages } from '../unsent/use-unsent-messages.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { AgentWindow } from './agent-window.tsx';
import { AreaTabs } from './area-tabs.tsx';
import { buildNavigation } from './build-navigation.ts';
import { CatchUpNotice } from './catch-up-notice.tsx';
import { pageStyles } from './page-styles.ts';
import { PauseBanner } from './pause-banner.tsx';
import { PauseControl } from './pause-control.tsx';
import { pickPause } from './pick-pause.ts';
import { PhoneLinks, SectionLinks } from './section-links.tsx';
import { ThemePicker } from './theme-picker.tsx';
import { useFirstStatus } from './use-first-status.ts';

const shell = css({
  display: 'flex',
  flexDirection: 'column',
  height: '100dvh',
  overflow: 'auto',
  color: 'text',
  backgroundColor: 'canvas',
});

// A page that fills the window, such as the conversation, takes all of this room and no more, however
// many rows stand above it.
const page = css({
  flex: '1',
  minHeight: '0',
  minWidth: '0',
  overflow: 'auto',
  position: 'relative',
  scrollbarWidth: 'thin',
});

const body = css({ display: 'flex', flex: '1', minWidth: '0', minHeight: '12rem' });
const content = css({ display: 'flex', flexDirection: 'column', minWidth: '0', flex: '1' });

const desktop = css({
  display: { base: 'none', md: 'block' },
  width: 'clamp(14rem,22vw,19rem)',
  padding: { base: '3', xl: '5' },
  flexShrink: '0',
  overflowY: 'auto',
});

const logo = css({ flexShrink: '0', marginInlineEnd: { md: '2', xl: '5' } });

const session = css({
  position: 'fixed',
  insetInlineStart: 'auto',
  top: 'token(sizes.appBar)',
  bottom: 'auto',
  insetInlineEnd: '3',
  margin: '0',
  padding: '0',
  color: 'text',
  backgroundColor: 'bg.card',
  borderColor: 'border.card',
  borderWidth: 'block',
  borderRadius: 'panel',
  maxWidth: 'calc(100vw - 1.5rem)',
  maxHeight: 'calc(100dvh - {sizes.appBar} - 1rem)',
  width: '19rem',
  _backdrop: { backgroundColor: 'scrim' },
});

const sessionButton = css({
  cursor: 'pointer',
  borderRadius: 'round',
  backgroundColor: 'bg.raised',
  flexShrink: '0',
  display: 'grid',
  placeItems: 'center',
  width: '40px',
  height: '40px',
  _hover: { backgroundColor: 'bg.slip' },
});

const bottom = css({
  height: { base: 'calc(3.75rem + env(safe-area-inset-bottom))', md: '0' },
  flexShrink: '0',
});

// It draws no box, so what is in it sticks to the window for the length of the whole page.
const over = css({ display: 'contents' });

const bar = css({
  alignItems: 'center',
  backgroundColor: 'canvas',
  paddingBlock: '1',
  display: 'flex',
  flexShrink: '0',
  gap: '2',
  height: 'appBar',
  justifyContent: 'space-between',
  paddingInline: { base: '3', lg: '6' },
  position: 'sticky',
  top: '0',
  zIndex: '10',
});

// The bar scrolls sideways inside itself when the entries outgrow the window, so the page never does.
// The Menu button beside it lists every entry at any width, so no link depends on that scroll.
const barNav = css({
  display: { base: 'none', md: 'flex' },
  flex: '1',
  gap: '5',
  minWidth: '0',
  overflowX: 'auto',
});

// On a phone these stand in the menu, so the page below keeps the room.
const barActions = css({ display: { base: 'none', xl: 'flex' }, flexShrink: '0', gap: '2' });

const drawerActions = css({
  alignItems: 'flex-start',
  display: { base: 'flex', xl: 'none' },
  flexWrap: 'wrap',
  gap: '2',
});

const menuButton = css({
  backgroundColor: 'surface',
  borderRadius: 'full',
  fontFamily: 'name',
  fontWeight: 'semibold',
  minHeight: '9',
  _hover: { backgroundColor: 'slip' },
  cursor: 'pointer',
  flexShrink: '0',
  _disabled: { cursor: 'default', opacity: 0.5 },
  fontSize: 'sm',
  paddingBlock: '1',
  paddingInline: '3',
});

const navLink = css({
  borderBottomWidth: '2px',
  borderColor: 'transparent',
  color: 'text',
  flexShrink: '0',
  fontSize: 'sm',
  paddingBlock: '1',
  whiteSpace: 'nowrap',
  _hover: { color: 'link' },
  _currentPage: { borderColor: 'link', color: 'link', fontWeight: 'semibold' },
});

const drawer = css({
  backgroundColor: 'canvas',
  borderInlineEndWidth: '1px',
  color: 'text',
  height: '100dvh',
  insetInlineStart: '0',
  margin: '0',
  maxHeight: '100dvh',
  maxWidth: '85vw',
  overflowY: 'auto',
  padding: '0',
  width: '18rem',
  _backdrop: { backgroundColor: 'scrim' },
  _open: {
    transition: 'inset-inline-start 200ms ease-out',
    _motionReduce: { transition: 'none' },
    _starting: { insetInlineStart: '-100%' },
  },
});

const panel = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  height: '100%',
  padding: '4',
});

const drawerNav = css({
  display: 'flex',
  flexDirection: 'column',
  gap: { base: '3', _touch: '0' },
  '& > a': { _touch: { paddingBlock: '3' } },
});

const alert = css({ marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', paddingTop: '2' });

export interface AppShellProps {
  readonly children: ReactNode;

  // what stands over the page, below the notices
  readonly popup: ReactNode;
  readonly signOut: () => Promise<void>;
}

export function AppShell(props: AppShellProps): ReactNode {
  const modules = useWebModules();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const nav = buildNavigation(modules, pathname);
  const areas = nav.areas;
  const grouped = areas.length > 0;
  const controls = grouped ? 'Session controls' : 'Menu';
  const current = nav.current;
  const entries = nav.entries;
  const hasWindow = areas.length > 0 && modules.some((module) => module.Glance !== undefined);
  const threadsRef = useRef<HTMLDialogElement>(null);
  const yap = areas.find((section) => section.label === 'Yap');
  const [showThreads, setShowThreads] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const signOut = useMutation({ mutationFn: props.signOut });
  const [isAsking, setAsking] = useState(false);
  const unsent = useUnsentMessages();
  const lost = unsent.entries.filter((entry) => entry.state !== 'sent').length;
  const nixie = useNixieClient();
  const holds = useQuery(buildOperationQuery(nixie, 'kernel.status', {})).data?.holds;
  const isStatusSettled = useFirstStatus();

  const startSignOut = (): void => {
    if (lost === 0) {
      signOut.mutate();
    } else {
      setAsking(true);
    }
  };

  const staySignedIn = (): void => {
    setAsking(false);
  };

  const isConfirming = isAsking && lost > 0;

  // A retry or another tab can clear the queue while the warning is open.
  if (isAsking && lost === 0) {
    setAsking(false);
  }

  const failure = signOut.isError ? (
    <p className={isConfirming ? undefined : alert} role="alert">
      Sign-out did not finish, so this browser stays signed in.{' '}
      {describeRequestError(signOut.error)}
    </p>
  ) : null;

  const handleOpen = (): void => {
    dialogRef.current?.showModal();
    setIsOpen(true);
  };

  const handleClose = (): void => {
    setIsOpen(false);
    buttonRef.current?.focus();
  };

  const closeDrawer = (): void => {
    dialogRef.current?.close();
  };

  return (
    <div className={shell}>
      <header className={bar}>
        {yap ? (
          <button
            className={css({
              display: { base: 'block', md: 'none' },
              padding: '2',
              cursor: 'pointer',
            })}
            type="button"
            aria-label="Browse threads"
            aria-expanded={showThreads}
            aria-haspopup="dialog"
            onClick={() => {
              setShowThreads(true);
              threadsRef.current?.showModal();
            }}
          >
            <Icon name="menu" size="24" />
          </button>
        ) : null}
        <Link className={logo} to="/" aria-label="nixie home">
          <Wordmark size="small" />
        </Link>
        {areas.length > 0 ? (
          <AreaTabs areas={areas} active={current?.label} />
        ) : (
          <nav aria-label="Main" className={barNav}>
            {entries.map((entry) => (
              <Link
                activeOptions={{ exact: entry.exact === true }}
                className={navLink}
                key={entry.to}
                to={entry.to}
              >
                {entry.label}
              </Link>
            ))}
          </nav>
        )}
        {hasWindow && isStatusSettled ? <AgentWindow /> : null}
        <CatchUpNotice />
        {holds === undefined ? null : (
          <div className={css({ display: { base: 'none', lg: 'block' }, flexShrink: '0' })}>
            <PauseControl holds={holds} />
          </div>
        )}
        {grouped ? null : (
          <div className={barActions}>
            <LockNow />
            <Pressable
              kind="plain"
              size="small"
              label="Sign out"
              disabled={signOut.isPending}
              onClick={startSignOut}
              type="button"
            />
          </div>
        )}
        <button
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label={controls}
          className={grouped ? sessionButton : menuButton}
          title={controls}
          onClick={handleOpen}
          ref={buttonRef}
          type="button"
        >
          {grouped ? (
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              <circle cx="5" cy="12" r="2.1" />
              <circle cx="12" cy="12" r="2.1" />
              <circle cx="19" cy="12" r="2.1" />
            </svg>
          ) : (
            'Menu'
          )}
        </button>
        <dialog
          aria-label={controls}
          className={grouped ? session : drawer}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDrawer();
            }
          }}
          onClose={(event) => {
            // React also passes up the close of a dialog inside this one.
            if (event.target === event.currentTarget) {
              handleClose();
            }
          }}
          ref={dialogRef}
        >
          <div className={panel}>
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              })}
            >
              <h2 className={css({ fontFamily: 'name', fontSize: 'xl' })}>{controls}</h2>
              <Pressable
                shape="round"
                size="small"
                kind="plain"
                type="button"
                aria-label="Close"
                icon="close"
                onClick={closeDrawer}
              />
            </div>
            <ThemePicker />
            <div
              className={
                grouped ? css({ display: 'flex', flexWrap: 'wrap', gap: '2' }) : drawerActions
              }
            >
              {holds === undefined ? null : <PauseControl holds={holds} onPaused={closeDrawer} />}
              <LockNow />
              <Pressable
                kind="plain"
                size="small"
                label="Sign out"
                disabled={signOut.isPending}
                onClick={() => {
                  closeDrawer();
                  startSignOut();
                }}
                type="button"
              />
            </div>
            {grouped ? null : (
              <nav aria-label="Main" className={drawerNav}>
                {entries.map((entry) => (
                  <Link
                    activeOptions={{ exact: entry.exact === true }}
                    className={navLink}
                    key={entry.to}
                    onClick={closeDrawer}
                    to={entry.to}
                  >
                    {entry.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
        </dialog>
      </header>
      <div>
        {holds !== undefined && pickPause(holds) !== null ? <PauseBanner /> : null}
        <ModuleNotices />
        <FailureNotice />
        <RetryNotice />
        <LockNotice className={alert} />
        {isConfirming ? (
          <AccessDialog heading="Sign out" onDismiss={signOut.isPending ? null : staySignedIn}>
            <div aria-label="Sign out" className={pageStyles.stack} role="group">
              <p>{describeLostMessages(lost)}</p>
              {failure}
              <div className={pageStyles.actions}>
                <Pressable
                  data-dialog-focus=""
                  disabled={signOut.isPending}
                  kind="plain"
                  label="Stay signed in"
                  onClick={staySignedIn}
                  size="medium"
                />
                <Pressable
                  disabled={signOut.isPending}
                  kind="pink"
                  label={`Sign out and remove ${lost === 1 ? 'it' : 'them'}`}
                  onClick={() => {
                    signOut.mutate();
                  }}
                  size="medium"
                />
              </div>
            </div>
          </AccessDialog>
        ) : (
          failure
        )}
      </div>
      {/* nothing written while you sign out could be asked about */}
      <div className={over} inert={signOut.isPending}>
        {isStatusSettled ? props.popup : null}
      </div>
      {yap ? (
        <dialog
          className={drawer}
          aria-label="Browse threads"
          ref={threadsRef}
          onClose={() => {
            setShowThreads(false);
          }}
          onClick={(event) => {
            if (
              event.target === event.currentTarget ||
              (event.target instanceof Element && event.target.closest('a'))
            ) {
              threadsRef.current?.close();
            }
          }}
        >
          <div className={panel}>
            <div className={css({ alignSelf: 'flex-end' })}>
              <Pressable
                type="button"
                size="small"
                kind="plain"
                shape="round"
                icon="close"
                aria-label="Close"
                onClick={() => threadsRef.current?.close()}
              />
            </div>
            {showThreads && isStatusSettled ? <SectionLinks section={yap} /> : null}
          </div>
        </dialog>
      ) : null}
      <div className={body} inert={signOut.isPending}>
        {current && pathname !== '/tinker' && isStatusSettled ? (
          <aside className={desktop}>
            <SectionLinks section={current} />
          </aside>
        ) : null}
        <div className={content}>
          {current && pathname !== '/tinker' ? <PhoneLinks section={current} /> : null}
          <div className={page}>{isStatusSettled ? props.children : null}</div>
        </div>
      </div>
      {areas.length > 0 ? <div className={bottom} /> : null}
    </div>
  );
}
