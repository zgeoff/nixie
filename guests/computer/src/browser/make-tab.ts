import type { Page } from 'playwright-core';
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
    holdsCard: false,
  };

  page.on('request', (request) => {
    keep(tab.requests, `${request.method()} ${request.url()}`);
  });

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
