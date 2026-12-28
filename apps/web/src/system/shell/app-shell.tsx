import { useMutation } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { FailureNotice } from '../failures/failure-notice.tsx';
import { LockNotice } from '../lock/lock-notice.tsx';
import { LockNow } from '../lock/lock-now.tsx';
import { ModuleNotices } from '../modules/module-notices.tsx';
import type { NavEntry } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { RetryNotice } from '../session/retry-notice.tsx';
import { describeLostMessages } from '../unsent/describe-lost-messages.ts';
import { useUnsentMessages } from '../unsent/use-unsent-messages.ts';
import { CatchUpNotice } from './catch-up-notice.tsx';
import { PauseBanner } from './pause-banner.tsx';
import { pickNavEntries } from './pick-nav-entries.ts';
import { ThemePicker } from './theme-picker.tsx';
import { useFirstStatus } from './use-first-status.ts';

const shell = css({ display: 'flex', flexDirection: 'column', minHeight: '100dvh' });

// A page that fills the window, such as the conversation, takes all of this room and no more, however
// many rows stand above it.
const page = css({ flexGrow: '1', position: 'relative' });

// It draws no box, so what is in it sticks to the window for the length of the whole page.
const over = css({ display: 'contents' });

const bar = css({
  alignItems: 'center',
  backgroundColor: 'canvas',
  borderBottomWidth: '1px',
  display: 'flex',
  flexShrink: '0',
  gap: '2',
  height: 'appBar',
  justifyContent: 'flex-end',
  paddingInline: '4',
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

const menuButton = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  flexShrink: '0',
  _disabled: { cursor: 'default', opacity: 0.5 },
  fontSize: 'sm',
  paddingBlock: '1',
  paddingInline: '3',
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

const drawerNav = css({ display: 'flex', flexDirection: 'column', gap: '3' });

const closeButton = css({
  alignSelf: 'flex-end',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  fontSize: 'sm',
  paddingBlock: '1',
  paddingInline: '3',
});

const alert = css({ marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', paddingTop: '2' });

export interface AppShellProps {
  readonly children: ReactNode;

  // what stands over the page, below the notices
  readonly popup: ReactNode;
  readonly signOut: () => Promise<void>;
}

export function AppShell(props: AppShellProps): ReactNode {
  const entries = pickNavEntries(useWebModules());
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const signOut = useMutation({ mutationFn: props.signOut });
  const [isAsking, setAsking] = useState(false);
  const unsent = useUnsentMessages();
  const lost = unsent.entries.filter((entry) => entry.state !== 'sent').length;
  const isStatusSettled = useFirstStatus();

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
        <nav aria-label="Main" className={barNav}>
          {entries.map((entry) => (
            <NavLink entry={entry} key={entry.to} />
          ))}
        </nav>
        <CatchUpNotice />
        <LockNow className={menuButton} />
        <button
          className={menuButton}
          disabled={signOut.isPending}
          onClick={() => {
            if (lost === 0) {
              signOut.mutate();
            } else {
              setAsking(true);
            }
          }}
          type="button"
        >
          Sign out
        </button>
        <button
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label="Menu"
          className={menuButton}
          onClick={handleOpen}
          ref={buttonRef}
          type="button"
        >
          Menu
        </button>
        <dialog
          aria-label="Menu"
          className={drawer}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDrawer();
            }
          }}
          onClose={handleClose}
          ref={dialogRef}
        >
          <div className={panel}>
            <button className={closeButton} onClick={closeDrawer} type="button">
              Close
            </button>
            <ThemePicker />
            <nav aria-label="Main" className={drawerNav}>
              {entries.map((entry) => (
                <NavLink entry={entry} key={entry.to} onFollow={closeDrawer} />
              ))}
            </nav>
          </div>
        </dialog>
      </header>
      <div>
        <PauseBanner />
        <ModuleNotices />
        <FailureNotice />
        <RetryNotice />
        <LockNotice className={alert} />
        {isAsking && lost > 0 ? (
          <div aria-label="Sign out" className={alert} role="group">
            <p>{describeLostMessages(lost)}</p>
            <button
              className={menuButton}
              disabled={signOut.isPending}
              onClick={() => {
                signOut.mutate();
              }}
              type="button"
            >
              Sign out and remove {lost === 1 ? 'it' : 'them'}
            </button>{' '}
            <button
              className={menuButton}
              onClick={() => {
                setAsking(false);
              }}
              type="button"
            >
              Stay signed in
            </button>
          </div>
        ) : null}
        {signOut.isError ? (
          <p className={alert} role="alert">
            Sign-out did not finish, so this browser stays signed in.{' '}
            {describeRequestError(signOut.error)}
          </p>
        ) : null}
      </div>
      {/* nothing written while you sign out could be asked about */}
      <div className={over} inert={signOut.isPending}>
        {isStatusSettled ? props.popup : null}
      </div>
      <div className={page} inert={signOut.isPending}>
        {isStatusSettled ? props.children : null}
      </div>
    </div>
  );
}

interface NavLinkProps {
  readonly entry: NavEntry;
  readonly onFollow?: () => void;
}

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

function NavLink(props: NavLinkProps): ReactNode {
  const entry = props.entry;
  const isAtHome = useRouterState({ select: (state) => state.location.pathname === '/' });

  // the link marks itself on its own address and the ones below it, which the home page is not
  return (
    <Link
      {...(isAtHome && entry.holdsHome === true ? { 'aria-current': 'page' } : {})}
      className={navLink}
      onClick={props.onFollow}
      to={entry.to}
    >
      {entry.label}
    </Link>
  );
}
