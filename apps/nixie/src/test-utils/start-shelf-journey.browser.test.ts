import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { startShelfJourney } from './start-shelf-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-shelf-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const installedAtMs = Date.UTC(2026, 11, 16, 12);

  const store = await writeInstalledStore(folder, installedAtMs);
  const webDir = await writeWebClientBuild(folder, 'test-utils/start-shelf-web.tsx');

  const served = await startShelfJourney({
    store,
    webDir,
    clock: buildJourneyClock(installedAtMs),
  });

  opened.stop = served.stop;

  return { ...served, openPage: () => openBrowserPage(served.url, served.issueCode) };
}

test('it opens a locked password with the recovery code after every passkey was lost', async () => {
  const ctx = await setupTest();
  const ref = await ctx.keep('marlow-harbour-47');
  const lost = await ctx.openPage();

  await lost.signInWithPasskey();
  await lost.view.navigate(`${ctx.url}/vault`);

  // The entries load above the button, and push it off the screen.
  await lost.waitForText('The vault holds no entry yet.');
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
  await found.enrol(hostCode);
  await found.waitForSelector('[role=dialog] input[type=checkbox]');
  await found.view.click('[role=dialog] input[type=checkbox]');
  await found.clickButton('Remove them and add this one');
  await found.waitForText('This passkey opens no locked secret yet.');

  // the lost passkey is over, so nothing but the recovery code opens the lock
  const left = await ctx.readPasskeysLeft();

  expect(left).toStrictEqual({ live: 1, copies: 0 });

  await found.view.navigate(`${ctx.url}/vault`);
  await found.waitForText('The vault holds no entry yet.');
  await found.waitForSelector('input[name=recovery-code]');
  await found.writeField('input[name=recovery-code]', String(code));
  await found.clickButton('Use the recovery code');
  await found.waitForText('Every passkey opens your locked secrets.');
  await found.view.navigate(`${ctx.url}/shelf/${encodeURIComponent(ref)}`);
  await found.clickButton('Show password');

  const shown = await found.waitForText('marlow-harbour-47');

  expect(shown).toInclude('marlow-harbour-47');
});
