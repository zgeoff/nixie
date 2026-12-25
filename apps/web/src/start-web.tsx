import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { buildBrowserClient } from './system/client/build-browser-client.ts';
import { createBrowserLock } from './system/lock/create-browser-lock.ts';
import { subscribeToBrowserEvents } from './system/lock/subscribe-to-browser-events.ts';
import { NoticeOrderContext } from './system/modules/notice-order-context.ts';
import { requireNoticeModules } from './system/modules/require-notice-modules.ts';
import type { WebModule } from './system/modules/types.ts';
import { documentBody } from './system/shell/document-body.ts';
import { WebApp } from './system/shell/web-app.tsx';
import { takeSignInReturn } from './system/sign-in/take-sign-in-return.ts';
import { themeStorageKey } from './system/theme/theme-storage-key.ts';
import { updateDocumentTheme } from './system/theme/update-document-theme.ts';
import { browserTabStorage } from './system/unsent/browser-tab-storage.ts';
import { startPlatformTimer } from './system/utils/start-platform-timer.ts';

export interface WebOptions {
  // the pages of this distribution's features, in the order the bar lists them
  readonly modules: readonly WebModule<string>[];

  // the names of the modules whose notices come first, in order; the rest follow in the bar's order
  readonly notices?: readonly string[];
}

// Starts the web client in the page that the build made. A distribution's web entry calls it once.
export function startWeb(options: WebOptions): void {
  const notices = options.notices ?? [];

  requireNoticeModules(options.modules, notices);
  updateDocumentTheme(themeStorageKey);

  // before anything else reads the address
  const signInReturn = takeSignInReturn({
    pathname: globalThis.location.pathname,
    hash: globalThis.location.hash,
    replace: (path) => {
      globalThis.history.replaceState(null, '', path);
    },
  });

  const root = globalThis.document.querySelector('#root');

  invariant(root, 'index.html holds the root element');

  globalThis.document.body.className = documentBody;

  // a bare fetch reference loses its `this` in a browser, so wrap it
  const client = buildBrowserClient((url, init) => fetch(url, init));

  const lock = createBrowserLock({
    client,
    now: readNow,
    startTimer: startPlatformTimer,
    storage: browserTabStorage,
    subscribeToEvents: subscribeToBrowserEvents,
  });

  createRoot(root).render(
    <StrictMode>
      <NoticeOrderContext value={notices}>
        <WebApp
          client={client}
          lock={lock}
          modules={options.modules}
          now={readNow}
          signInReturn={signInReturn}
        />
      </NoticeOrderContext>
    </StrictMode>,
  );
}

function readNow(): number {
  return Date.now();
}
