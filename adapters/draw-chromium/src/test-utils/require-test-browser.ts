import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import invariant from 'tiny-invariant';

// The browser that the image installs when this machine has it, since an older one rounds sizes, or
// else the machine's own.
export function requireTestBrowser(): string {
  const pinned = chromium.executablePath();
  const found = existsSync(pinned) ? pinned : (Bun.which('google-chrome') ?? Bun.which('chromium'));

  invariant(found !== null, 'the browser tests need Chrome or Chromium');

  return found;
}
