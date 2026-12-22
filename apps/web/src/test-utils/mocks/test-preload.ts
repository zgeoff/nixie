import { afterEach } from 'bun:test';
import { faker } from '@faker-js/faker';
import { devicePagePaths } from '@heynixie/contract';
import { addMockHandlers } from '@heynixie/mock-server';
import { IDBFactory } from 'fake-indexeddb';
import { createRoot } from 'react-dom/client';
import { browserCookies } from './browser-cookies';
import { connectionStore } from './connection-store';
import { featureStore } from './feature-store';
import { handlers } from './handlers';
import { mcpStore } from './mcp-store';
import { mockLive } from './mock-live';
import { store } from './store';
import { webOrigin } from './web-origin';

faker.seed(321);

// happy-dom has no IndexedDB.
globalThis.indexedDB = new IDBFactory();

// happy-dom opens on about:blank, where the browser client cannot resolve /rpc.
globalThis.happyDOM.setURL(`${webOrigin}/`);

// A frame of the device page loads a document with no script, which the interceptor answers.
globalThis.happyDOM.settings.enableIframePageLoading = true;

globalThis.happyDOM.settings.fetch.interceptor = {
  beforeAsyncRequest: (context) => {
    const isFrame = new URL(context.request.url).pathname.startsWith(devicePagePaths.frames);

    const frame = new context.window.Response('<!doctype html><title>page</title>', {
      headers: { 'content-type': 'text/html' },
    });

    const answer = isFrame ? frame : undefined;

    return Promise.resolve(answer);
  },
};

// Any React root inside the document marks it as listened to, so a later root on the document
// itself, which the route tests render, adds no listener and hears no click. A root on the document
// here makes it listen before any test.
createRoot(globalThis.document).unmount();
addMockHandlers(...handlers);

// React holds a route's first render until its stylesheet and the preload of it load. happy-dom loads
// no file here, so it reports each one as loaded, and it never fires `load` on a preload link.
globalThis.happyDOM.settings.handleDisabledFileLoadingAsSuccess = true;

new MutationObserver((mutations) => {
  for (const node of mutations.flatMap((mutation) => [...mutation.addedNodes])) {
    if (node instanceof HTMLLinkElement && node.rel === 'preload') {
      node.dispatchEvent(new Event('load'));
    }
  }
}).observe(globalThis.document, { childList: true, subtree: true });

afterEach(() => {
  store.reset();
  connectionStore.reset();
  featureStore.reset();
  mcpStore.reset();
  mockLive.reset();
  browserCookies.clear();
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();

  globalThis.indexedDB = new IDBFactory();

  globalThis.happyDOM.settings.device.prefersColorScheme = 'light';
  delete globalThis.document.documentElement.dataset['theme'];

  // The connection page adds Google's scripts to the shared document, which outlives each test.
  for (const script of globalThis.document.querySelectorAll('script')) {
    script.remove();
  }
});
