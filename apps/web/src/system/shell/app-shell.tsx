import { ErrorNote, Inline, Pressable, SidePanel, Wordmark } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { LockNotice } from '../lock/lock-notice.tsx';
import { LockNow } from '../lock/lock-now.tsx';
import { ModuleNotices } from '../modules/module-notices.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { RequestSignOutContext } from '../session/request-sign-out-context.ts';
import { RetryNotice } from '../session/retry-notice.tsx';
import { SignOutDialog } from '../session/sign-out-dialog.tsx';
import { useUnsentMessages } from '../unsent/use-unsent-messages.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { AreaTabs } from './area-tabs.tsx';
import { buildNavigation } from './build-navigation.ts';
import { CatchUpNotice } from './catch-up-notice.tsx';
import { PAGE_SCROLL_ID } from './constants.ts';
import { PageToolsContext } from './page-tools-context.ts';
import { PauseBanner } from './pause-banner.tsx';
import { PauseControl } from './pause-control.tsx';
import { pickPause } from './pick-pause.ts';
import { PhoneLinks, SectionLinks } from './section-links.tsx';
import { ShellTools } from './shell-tools.tsx';
import { ThemePicker } from './theme-picker.tsx';
import { useFirstStatus } from './use-first-status.ts';
import { useWideWindow } from './use-wide-window.ts';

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
  const [destination, setDestination] = useState<HTMLDivElement | null>(null);
  const wide = useWideWindow();
  const yap = areas.find((section) => section.label === 'Yap');
  const [showThreads, setShowThreads] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const signOut = useMutation({ mutationFn: props.signOut });
  const [signOutChoice, setSignOutChoice] = useState<'clear' | 'unsent' | null>(null);
  const unsent = useUnsentMessages();
  const lost = unsent.entries.filter((entry) => entry.state !== 'sent').length;
  const nixie = useNixieClient();
  const holds = useQuery(buildOperationQuery(nixie, 'kernel.status', {})).data?.holds;
  const isStatusSettled = useFirstStatus();

  const startSignOut = (): void => {
    signOut.reset();

    const choice = lost > 0 ? 'unsent' : 'clear';

    setSignOutChoice(choice);
  };

  const staySignedIn = (): void => {
    signOut.reset();

    setSignOutChoice(null);
  };

  // A retry or another tab can clear the queue while the warning is open.
  if (signOutChoice === 'unsent' && lost === 0 && !signOut.isPending) {
    setSignOutChoice(null);
  }

  const isConfirming = signOutChoice !== null;

  const failure = signOut.isError ? (
    <div className={isConfirming ? undefined : alert}>
      <ErrorNote>
        Sign-out did not finish, so this browser stays signed in.{' '}
        {describeRequestError(signOut.error)}
      </ErrorNote>
    </div>
  ) : null;

  const closeDrawer = (): void => {
    setIsOpen(false);
  };

  return (
    <div className={shell}>
      <header className={bar}>
        {yap ? (
          <div className={css({ display: { base: 'block', md: 'none' } })}>
            <Pressable
              aria-expanded={showThreads}
              aria-haspopup="dialog"
              aria-label="Browse threads"
              icon="menu"
              kind="quiet"
              onClick={() => {
                setShowThreads(true);
              }}
              shape="round"
              size="small"
            />
          </div>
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
                activeOptions={{ exact: entry.exact === true, includeSearch: false }}
                className={navLink}
                key={entry.to}
                to={entry.to}
              >
                {entry.label}
              </Link>
            ))}
          </nav>
        )}
        <CatchUpNotice />
        {grouped || holds === undefined ? null : (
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
        <ShellTools
          label={controls}
          destination={destination}
          hasWindow={hasWindow && isStatusSettled}
          isOpen={isOpen}
          onOpen={() => {
            setIsOpen(true);
          }}
          buttonRef={buttonRef}
        />
        {isOpen ? (
          <SidePanel
            heading={controls}
            onClose={closeDrawer}
            placement={grouped ? { kind: 'anchor', name: '--session-tools' } : { kind: 'start' }}
          >
            <ThemePicker />
            {modules.map((module) =>
              module.SessionControl === undefined ? null : (
                <module.SessionControl key={module.name} />
              ),
            )}
            <div className={grouped ? undefined : css({ display: { xl: 'none' } })}>
              <Inline>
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
              </Inline>
            </div>
            {grouped ? null : (
              <nav aria-label="Main" className={drawerNav}>
                {entries.map((entry) => (
                  <Link
                    activeOptions={{ exact: entry.exact === true, includeSearch: false }}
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
          </SidePanel>
        ) : null}
      </header>
      <div>
        {holds !== undefined && pickPause(holds) !== null ? <PauseBanner /> : null}
        <ModuleNotices />
        <RetryNotice />
        <LockNotice />
        {isConfirming ? (
          <SignOutDialog
            lost={lost}
            pending={signOut.isPending}
            onCancel={staySignedIn}
            onConfirm={() => {
              signOut.mutate();
            }}
          >
            {failure}
          </SignOutDialog>
        ) : (
          failure
        )}
      </div>
      {/* nothing written while you sign out could be asked about */}
      <div className={over} inert={signOut.isPending}>
        {isStatusSettled ? props.popup : null}
      </div>
      {yap && showThreads ? (
        <SidePanel
          heading="Browse threads"
          onClose={() => {
            setShowThreads(false);
          }}
          placement={{ kind: 'start' }}
        >
          <div
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest('a')) {
                setShowThreads(false);
              }
            }}
          >
            {isStatusSettled ? <SectionLinks section={yap} /> : null}
          </div>
        </SidePanel>
      ) : null}
      <div className={body} inert={signOut.isPending}>
        {current && pathname !== '/tinker' && isStatusSettled ? (
          <aside className={desktop}>
            <SectionLinks section={current} />
          </aside>
        ) : null}
        <div className={content}>
          {current && pathname !== '/tinker' ? <PhoneLinks section={current} /> : null}
          <div className={page} data-scroll-restoration-id={PAGE_SCROLL_ID}>
            <RequestSignOutContext value={startSignOut}>
              <PageToolsContext value={grouped && wide ? setDestination : null}>
                {isStatusSettled ? props.children : null}
              </PageToolsContext>
            </RequestSignOutContext>
          </div>
        </div>
      </div>
      {areas.length > 0 ? <div className={bottom} /> : null}
    </div>
  );
}
