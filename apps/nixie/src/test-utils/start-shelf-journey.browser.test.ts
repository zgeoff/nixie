import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { startShelfJourney } from './start-shelf-journey.ts';
import { writeJourneyStore } from './write-journey-store.ts';
import { writeShelfWebClientBuild } from './write-shelf-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-shelf-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const installedAtMs = Date.UTC(2026, 11, 16, 12);

  const store = await writeJourneyStore(folder);
  const webDir = await writeShelfWebClientBuild(folder);

  const served = await startShelfJourney({
    store,
    webDir,
    clock: buildJourneyClock(installedAtMs),
  });

  registerTestCleanup(served.stop);

  return { ...served, openPage: () => openBrowserPage(served.url, served.issueCode) };
}

test('it opens a locked password with the recovery code after every passkey was lost', async () => {
  const ctx = await setupTest();
  const ref = await ctx.keep('marlow-harbour-47');
  const lost = await ctx.openPage();

  await lost.signInWithPasskey();
  await lost.view.navigate(`${ctx.url}/vault`);
  await lost.clickButton('Set up locks');
  await lost.waitForSelector('[aria-label="Recovery code"]');

  const code: unknown = await lost.view.evaluate(
    'document.querySelector(\'[aria-label="Recovery code"]\').textContent',
  );

  await ctx.lock(ref);
  await lost.view.cdp('Network.clearBrowserCookies');

  const found = await ctx.openPage();
  const hostCode = await ctx.issueCode();

  await found.view.navigate(`${ctx.url}/`);
  await found.addAuthenticator();
  await found.waitForSelector('input[autocomplete=one-time-code]');

  await found.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 640,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await found.enrol(hostCode);
  await found.waitForSelector('dialog[open] input[type=checkbox]');
  await found.view.click('dialog[open] input[type=checkbox]');
  await found.waitForButton('Remove them and add this one');
  await found.waitForPaint();

  const fits = await found.view.evaluate(`(() => {
    const dialog = document.querySelector('dialog[open]');
    return dialog.scrollWidth <= dialog.clientWidth &&
      [...dialog.querySelectorAll('button')].every(button => {
        const box = button.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth;
      });
  })()`);

  expect(fits).toBe(true);

  await found.clickButton('Remove them and add this one');

  await found.waitForText(
    'Use your recovery code in Vault to open locked secrets with this passkey.',
  );

  await found.view.press('Escape');
  await found.waitForSelector('body:not(:has(dialog[open]))');
  await found.view.cdp('Emulation.clearDeviceMetricsOverride');

  // the lost passkey is over, so nothing but the recovery code opens the lock
  const left = await ctx.readPasskeysLeft();

  expect(left).toStrictEqual({ live: 1, copies: 0 });

  await found.view.navigate(`${ctx.url}/vault`);
  await found.waitForSelector('input[name=recovery-code]');
  await found.writeField('input[name=recovery-code]', String(code));
  await found.clickButton('Use the recovery code');
  await found.waitForText('Every passkey opens your locked secrets.');
  await found.view.navigate(`${ctx.url}/shelf/${encodeURIComponent(ref)}`);
  await found.clickButton('Show password');

  const shown = await found.waitForText('marlow-harbour-47');

  expect(shown).toInclude('marlow-harbour-47');
});
