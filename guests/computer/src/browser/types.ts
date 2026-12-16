import type { ComputerReply } from '@heynixie/wire/computer';
import type { BrowserContext, Page } from 'playwright-core';

export type BrowserScanResult = 'blockedbyclient' | 'failed' | null;

export interface Tab {
  readonly page: Page;

  // A later navigation can start before the earlier scan finishes.
  navigation: { refusal: Extract<ComputerReply, { kind: 'failed' }> | null };

  // Only the fill in this tab waits for its outstanding scans.
  fillScans: Set<Promise<BrowserScanResult>> | null;

  // the status of the tab's last navigation
  status: number;

  // the last requests and console lines of the page, for a page dump
  readonly requests: string[];
  readonly consoleLines: string[];

  // the fetch and XHR requests of the page that have not finished yet
  pendingFetches: number;

  // true from a card fill until the page has no card field that still holds a value
  holdsCard: boolean;
}

export interface BrowserState {
  readonly context: BrowserContext;
  readonly tabs: Map<string, Tab>;
  counter: number;

  // true while a tool opens a tab, so the tab is not taken for one that a person opened
  isOpening: boolean;

  // true until the first reply tells the server that the disk started empty
  isDiskNew: boolean;
}

// How far a fill got, so a fill that throws or times out says whether it may have typed or submitted
export interface FillProgress {
  // set once a value may have reached a field
  hasFilled: boolean;

  // set just before the submit control is pressed
  hasClicked: boolean;
}

// The scans of the guest's scan channel, which every request of Chromium passes
export interface ScanGate {
  readonly scan: (url: string) => Promise<void>;
  readonly scanText: (text: string) => Promise<void>;

  // scans a request's Cookie header, which Chromium sends apart from the rest of the request
  readonly scanCookies: (text: string) => Promise<void>;
}
