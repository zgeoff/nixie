import type { BrowserContext, CDPSession, Page, Response } from 'playwright-core';
import type { RequestGate } from '../gate/types.ts';
import type { TerminalAccount } from '../shell/terminal-account.ts';

export interface Tab {
  readonly id: string;
  readonly page: Page;
  readonly session: CDPSession;

  // Chromium's own ID of the tab's top frame
  readonly frameID: string;
  readonly gate: RequestGate;

  // how many documents the tab has shown
  documents: number;

  // when the tab showed the last of them, on the clock of performance.now()
  shownAtMs: number;

  // the document whose controls have names, and the number of the next new name
  names: { readonly page: number; readonly next: number };

  // the answer that the last page load of the tab got
  response: Response | null;

  // the page's fetches that have not finished yet
  pendingFetches: number;

  // the page loads of the tab that have not finished yet
  pendingLoads: number;

  // Every main-frame navigation, including ones that have yet to commit.
  loadsStarted: number;

  // the document that holds a value which nixie typed, or null
  typedOn: number | null;

  // told once when the tab leaves that document or closes
  onLeft: (() => void) | null;

  // true from the first card value typed until no card field holds one, or the tab leaves the page
  holdsCard: boolean;
}

export interface BrowserState {
  readonly context: BrowserContext;

  // the account that the browser runs as, which owns the files it downloads
  readonly account: TerminalAccount;
  readonly gate: RequestGate;
  readonly tabs: Map<string, Tab>;

  // the tab of each page, from the moment that one is being made
  readonly tabOf: WeakMap<Page, Promise<Tab>>;

  // The number of the last tab. It goes on over a restart of the browser, so no tab takes the name
  // of an earlier one.
  lastTab: number;

  // How many pages that held a typed value a tab has only just left. Such a page can still send a
  // last request.
  leavingPages: number;

  // true while an ask opens a tab, so the tab is not taken for one that a person opened
  isOpening: boolean;
}
