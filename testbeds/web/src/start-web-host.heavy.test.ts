import { expect, onTestFinished, test } from 'bun:test';
import { buildSyntheticModel } from './build-synthetic-model.ts';
import { startWebHost } from './start-web-host.ts';
import { openBrowserPage } from './test-utils/open-browser-page.ts';
import { readWebClientBuild } from './test-utils/read-web-client-build.ts';

test('it streams nixie reply under the owner message', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('Which bed gets the tomatoes?');

  const shown = await page.waitForText('only reads your words back');

  expect(shown).toInclude('You wrote: Which bed gets the tomatoes?');
});

test('it runs a held call once the owner approves it in Approvals', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('note: compost rota for approval');
  await page.waitForText('1 call waits for your approval.');
  await page.view.click('a[href="/approvals"]');
  await page.waitForText('notebook.write');
  await page.view.click('button[name=approve]');

  const shown = await page.waitForText('Approved. nixie ran it.');

  expect(shown).not.toInclude('Nothing waits for your approval.');
});

test('it keeps a card that says how the call ended when another tab answered it first', async () => {
  const ctx = await setupTest();
  const stale = await ctx.openPage();
  const other = await ctx.openPage();

  await stale.signIn();
  await stale.send('note: seed swap for approval');
  await stale.waitForText('1 call waits for your approval.');
  await stale.view.click('a[href="/approvals"]');
  await stale.waitForText('notebook.write');
  await stale.setOffline(true);
  await stale.view.click('button[name=approve]');
  await other.signIn();
  await other.view.navigate(`${ctx.host.url}/approvals`);
  await other.waitForText('notebook.write');
  await other.view.click('button[name=reject]');
  await other.waitForText('Rejected. nixie did not run it.');
  await stale.setOffline(false);

  const shown = await stale.waitForText('It was already answered: rejected.', 30_000);

  expect(shown).toInclude('notebook.write');
});

test('it drops the words of a message the owner forgot while no live update reaches the page', async () => {
  const ctx = await setupTest();
  const writer = await ctx.openPage();
  const page = await ctx.openPage();

  await writer.signIn();
  await writer.send('Pansies go in the window box');
  await writer.waitForText('You wrote: Pansies go in the window box');
  await page.blockLiveUpdates();
  await page.signIn();
  await page.waitForText('Pansies go in the window box');
  await page.clickButton('Forget');
  await page.clickButton('Forget for good');

  const shown = await page.waitForText('— forgotten');

  expect(shown).toInclude('You\n— forgotten');
});

test('it keeps an unsent message and the draft when the owner moves to another page and back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.setOffline(true);
  await page.send('Rhubarb wants shade');
  await page.waitForText('Rhubarb wants shade');
  await page.view.click('textarea');
  await page.view.type('Half a note on leeks');
  await page.view.click('a[href="/activity"]');
  await page.waitForText('Everything nixie recorded');
  await page.view.click('a[href="/"]');
  await page.waitForSelector('textarea');
  await page.setOffline(false);

  const shown = await page.waitForText('You wrote: Rhubarb wants shade', 30_000);
  const draft: unknown = await page.view.evaluate("document.querySelector('textarea').value");

  expect({ hasMessage: shown.includes('Rhubarb wants shade'), draft }).toStrictEqual({
    hasMessage: true,
    draft: 'Half a note on leeks',
  });
});

test('it clears the draft when the owner signs out', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.view.click('textarea');
  await page.view.type('Half a note on leeks');
  await page.clickButton('Sign out');
  await page.signIn();

  const draft: unknown = await page.view.evaluate("document.querySelector('textarea').value");

  expect(draft).toBe('');
});

test('it shows a reply sent after nixie restarts under the open page', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('Before the restart');
  await page.waitForText('You wrote: Before the restart');
  await ctx.host.restart();
  await page.send('After the restart');

  const shown = await page.waitForText('You wrote: After the restart', 30_000);

  expect(shown).toInclude('You wrote: Before the restart');
});

test('it asks for the token again when nixie refuses it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.view.navigate(`${ctx.host.url}/`);
  await page.waitForSelector('input[type=password]');
  await page.view.click('input[type=password]');
  await page.view.type('a-token-nixie-never-issued');
  await page.view.press('Enter');

  const shown = await page.waitForText('nixie refused that token');

  expect(shown).toInclude('Sign in to nixie');
});

async function setupTest() {
  const host = await startWebHost({
    provider: buildSyntheticModel({ wordDelayMs: 5 }),
    webFolder: readWebClientBuild(),
    holdWord: 'approval',
    port: 0,
  });

  onTestFinished(async () => {
    await host.stop();
  });

  return { host, openPage: () => openBrowserPage(host.url, host.token) };
}
