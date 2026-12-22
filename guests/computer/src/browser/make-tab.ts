import type { Page, Request } from 'playwright-core';
import type { Tab } from './types';

// A tab over a page, which keeps the last URLs the page requested and the last lines of its console
// for a page dump. A line never holds a typed value: the console shows what the page logs.
export function makeTab(page: Page): Tab {
  const tab: Tab = {
    page,
    navigation: { refusal: null },
    fillScans: null,
    status: 0,
    requests: [],
    consoleLines: [],
    pendingFetches: 0,
    holdsCard: false,
  };

  page.on('request', (request) => {
    keep(tab.requests, `${request.method()} ${request.url()}`);

    if (isFetch(request)) {
      tab.pendingFetches += 1;
    }
  });

  const settle = (request: Request) => {
    if (isFetch(request)) {
      tab.pendingFetches = Math.max(0, tab.pendingFetches - 1);
    }
  };

  page.on('requestfinished', settle);
  page.on('requestfailed', settle);

  page.on('console', (message) => {
    keep(tab.consoleLines, `${message.type()}: ${message.text()}`);
  });

  page.on('pageerror', (error) => {
    keep(tab.consoleLines, `pageerror: ${error.message}`);
  });

  return tab;
}

const keptLines = 500;

function keep(lines: string[], line: string): void {
  lines.push(line);

  if (lines.length > keptLines) {
    lines.shift();
  }
}

function isFetch(request: Request): boolean {
  const type = request.resourceType();

  return type === 'fetch' || type === 'xhr';
}
