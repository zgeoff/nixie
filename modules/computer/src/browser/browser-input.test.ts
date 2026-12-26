import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test.each([
  'computer.browser-open',
  'computer.browser-navigate',
  'computer.browser-reload',
  'computer.browser-read',
  'computer.browser-click',
  'computer.browser-fill',
])('it tells the assistant in %s that trying again gets past no block', async (operation) => {
  const ctx = await startComputerHost();

  expect(ctx.assistant.findListing(operation)?.description).toContain(
    "blocked says why, and trying again won't get past it",
  );
});

test.each([
  'computer.browser-open',
  'computer.browser-navigate',
  'computer.browser-reload',
  'computer.browser-read',
  'computer.browser-screenshot',
  'computer.browser-scroll',
  'computer.browser-click',
  'computer.browser-fill',
  'computer.browser-download',
  'computer.browser-close',
])('it tells the assistant in %s how long a tab that nobody uses stays open', async (operation) => {
  const ctx = await startComputerHost();

  expect(ctx.assistant.findListing(operation)?.description).toEndWith(
    ' The computer sleeps after 30 minutes without use, which closes every tab and keeps the sign-ins, so open the page again then.',
  );
});
