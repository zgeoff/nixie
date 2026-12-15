import type { AskScan, AskScanText, ComputerScanAsks } from '@heynixie/wire/computer';
import type { ScanGate } from './browser/types';

export interface ScanChannel {
  // The terminal proxy always requests full scans.
  readonly scan: AskScan;
  readonly scanText: AskScanText;
  readonly browser: ScanGate;

  // opens the channel, with the asks that the wire gives the guest before its first frame
  readonly bind: (asks: ComputerScanAsks) => void;
}

// The guest's one way to ask the server for a scan, which stays open for the guest's life. Chromium
// and the terminal's proxy hold it from their start, and a request that is made while no tool call
// runs is scanned like any other. Nothing is allowed through before the channel opens.
export function makeScanChannel(): ScanChannel {
  const bound: { current: ComputerScanAsks | null } = { current: null };

  const requireAsks = (): ComputerScanAsks => {
    if (bound.current === null) {
      throw new Error('the scan channel is not open');
    }

    return bound.current;
  };

  return {
    scan: (url) => Promise.try(() => requireAsks().askScan(url)),
    scanText: (text) => Promise.try(() => requireAsks().askScanText(text)),
    browser: {
      scan: (url) => Promise.try(() => requireAsks().askScanBrowserURL(url)),
      scanText: (text) => Promise.try(() => requireAsks().askScanBrowserText(text)),
      scanCookies: (text) => Promise.try(() => requireAsks().askScanCookies(text)),
    },
    bind: (asks) => {
      bound.current = asks;
    },
  };
}
