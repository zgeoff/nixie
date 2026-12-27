import { ignoreRejection } from '@zgeoff/std';
import type { Page, Request } from 'playwright-core';
import type { BrowserState, Tab } from './types.ts';

// Makes a page a tab, and gives the same tab each time it is asked for that page, even while the
// first one is still being made.
export function createTab(state: BrowserState, page: Page): Promise<Tab> {
  const made = state.tabOf.get(page) ?? startTab(state, page);

  state.tabOf.set(page, made);

  return made;
}

// Gives a page the next tab name, and drops the tab when the page closes. A page that already shows
// a document counts it as the tab's first.
async function startTab(state: BrowserState, page: Page): Promise<Tab> {
  state.lastTab += 1;

  const id = `t${String(state.lastTab)}`;

  const session = await state.context.newCDPSession(page);
  const tree = await session.send('Page.getFrameTree');

  const tab: Tab = {
    id,
    page,
    session,
    frameID: tree.frameTree.frame.id,
    gate: state.gate,
    documents: page.url() === 'about:blank' ? 0 : 1,
    shownAtMs: performance.now(),
    names: { page: 0, next: 1 },
    response: null,
    pendingFetches: 0,
    pendingLoads: 0,
    loadsStarted: 0,
    typedOn: null,
    onLeft: null,
    holdsCard: false,
  };

  session.on('Page.frameNavigated', (navigated) => {
    if (navigated.frame.parentId === undefined) {
      tab.documents += 1;
      tab.shownAtMs = performance.now();

      leaveTyped(state, tab);
    }
  });

  await session.send('Page.enable');

  page.on('response', (response) => {
    if (isPageLoad(response.request(), page)) {
      tab.response = response;
    }
  });

  const fetches = new Set<Request>();
  const loads = new Set<Request>();

  const writeCounts = (): void => {
    tab.pendingFetches = fetches.size;
    tab.pendingLoads = loads.size;
  };

  page.on('request', (request) => {
    if (isPageLoad(request, page)) {
      loads.add(request);

      tab.loadsStarted += 1;
    } else if (['fetch', 'xhr'].includes(request.resourceType())) {
      fetches.add(request);
    }

    writeCounts();
  });

  const settle = (request: Request): void => {
    fetches.delete(request);
    loads.delete(request);

    writeCounts();
  };

  page.on('requestfinished', settle);
  page.on('requestfailed', settle);

  page.on('close', () => {
    state.tabs.delete(id);

    leaveTyped(state, tab);
    ignoreRejection(session.detach(), 'the page took its session with it');
  });

  state.tabs.set(id, tab);

  return tab;
}

// how long the scripts of a page that a tab left can still send something
const LAST_REQUESTS_MS = 2000;

// Nothing that nixie typed is left once the tab shows another document. Chromium runs the last
// scripts of the old page after that, so nixie hears of it, and stops checking requests, only later.
function leaveTyped(state: BrowserState, tab: Tab): void {
  const onLeft = tab.onLeft;

  tab.typedOn = null;
  tab.holdsCard = false;
  tab.onLeft = null;

  if (onLeft !== null) {
    state.leavingPages += 1;

    setTimeout(() => {
      state.leavingPages -= 1;

      onLeft();
    }, LAST_REQUESTS_MS);
  }
}

function isPageLoad(request: Request, page: Page): boolean {
  if (!request.isNavigationRequest()) {
    return false;
  }

  try {
    return request.frame() === page.mainFrame();
  } catch {
    // a request that came before its frame did
    return false;
  }
}
