/* oxlint-disable import/no-unassigned-import -- load the typefaces only in the client, outside the screen drawing bundle */
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/gabarito/500.css';
import '@fontsource/gabarito/600.css';
import '@fontsource/gabarito/700.css';
/* oxlint-enable import/no-unassigned-import */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { buildBrowserClient } from './system/client/build-browser-client.ts';
import { createBrowserLock } from './system/lock/create-browser-lock.ts';
import { subscribeToBrowserEvents } from './system/lock/subscribe-to-browser-events.ts';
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
}

// Starts the web client in the page that the build made. A distribution's web entry calls it once.
export function startWeb(options: WebOptions): void {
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
      <WebApp
        client={client}
        lock={lock}
        modules={options.modules}
        now={readNow}
        signInReturn={signInReturn}
      />
    </StrictMode>,
  );
}

function readNow(): number {
  return Date.now();
}
