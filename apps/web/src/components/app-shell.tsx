import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { RetryNotice } from '../session/retry-notice.tsx';
import { css } from '../styled-system/css';
import { ThemePicker } from './theme-picker.tsx';

interface NavEntry {
  readonly exact: boolean;
  readonly label: string;
  readonly to: string;
}

const entries = [
  { exact: true, label: 'Conversation', to: '/' },
  { exact: false, label: 'Approvals', to: '/approvals' },
  { exact: false, label: 'Activity', to: '/activity' },
  { exact: false, label: 'Notebook', to: '/notebook' },
  { exact: false, label: 'Reminders', to: '/reminders' },
  { exact: false, label: 'Tasks', to: '/tasks' },
  { exact: false, label: 'Memory', to: '/memory' },
] as const satisfies readonly NavEntry[];

const bar = css({
  alignItems: 'center',
  backgroundColor: 'canvas',
  borderBottomWidth: '1px',
  display: 'flex',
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
  readonly signOut: () => Promise<void>;
}

export function AppShell(props: AppShellProps): ReactNode {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const signOut = useMutation({ mutationFn: props.signOut });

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
    <>
      <header className={bar}>
        <nav aria-label="Main" className={barNav}>
          {entries.map((entry) => (
            <Link
              activeOptions={{ exact: entry.exact }}
              className={navLink}
              key={entry.to}
              to={entry.to}
            >
              {entry.label}
            </Link>
          ))}
        </nav>
        <button
          className={menuButton}
          disabled={signOut.isPending}
          onClick={() => {
            signOut.mutate();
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
                <Link
                  activeOptions={{ exact: entry.exact }}
                  className={navLink}
                  key={entry.to}
                  onClick={closeDrawer}
                  to={entry.to}
                >
                  {entry.label}
                </Link>
              ))}
            </nav>
          </div>
        </dialog>
      </header>
      <RetryNotice />
      {signOut.isError ? (
        <p className={alert} role="alert">
          Sign-out did not finish, so this browser stays signed in.{' '}
          {describeCallError(signOut.error)}
        </p>
      ) : null}
      {props.children}
    </>
  );
}
