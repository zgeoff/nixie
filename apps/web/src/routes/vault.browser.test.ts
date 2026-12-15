import { expect, onTestFinished, test } from 'bun:test';
import { z } from 'zod';
import { mockPasskeyCode } from '../test-utils/mocks/passkey-rows';
import { store } from '../test-utils/mocks/store';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { setupSignedInBrowser } from '../test-utils/setup-signed-in-browser';
import { startBuiltWeb } from '../test-utils/start-built-web';
import { startFrontProxy } from '../test-utils/start-front-proxy';
import { startStubAPI } from '../test-utils/start-stub-api';
import { waitForPage } from '../test-utils/wait-for-page';

async function setupTest() {
  const authenticatorSchema = z.object({ authenticatorId: z.string() });
  const credentialsSchema = z.object({ credentials: z.array(z.unknown()) });
  const api = startStubAPI();

  const web = await startBuiltWeb(api.url);

  const proxy = startFrontProxy({ apiURL: api.url, webURL: web.url });

  // WebAuthn refuses an IP address as the RP ID, so the page opens on localhost
  const appURL = proxy.url.replace('127.0.0.1', 'localhost');

  const view = new Bun.WebView({ backend: 'chrome' });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({ deviceName: 'laptop' });

  await setupSignedInBrowser(view, { appURL, token: session.token });

  await view.cdp('WebAuthn.enable');

  const addedRaw = await view.cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      automaticPresenceSimulation: true,
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      protocol: 'ctap2',
      transport: 'internal',
    },
  });

  const added = authenticatorSchema.parse(addedRaw);

  onTestFinished(async () => {
    await view.cdp('WebAuthn.removeVirtualAuthenticator', {
      authenticatorId: added.authenticatorId,
    });

    await view.cdp('WebAuthn.disable');
  });

  // Bun runs one Chrome for the whole test process, and runs these hooks in the order they were
  // added, so the view closes after its authenticator is gone.
  onTestFinished(() => {
    view.close();
  });

  await vaultStore.groups.create({ shortID: 'g-default', name: 'default', isDefault: true });

  return {
    api,
    appURL,
    view,
    countCredentials: async () => {
      const raw = await view.cdp('WebAuthn.getCredentials', {
        authenticatorId: added.authenticatorId,
      });

      return credentialsSchema.parse(raw).credentials.length;
    },
    waitForPage: (expression: string) => waitForPage(view, expression, 8000),
  };
}

test('it locks an entry with the PRF output of a real passkey, reveals it with a tap and unlocks it', async () => {
  const ctx = await setupTest();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'default',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-8',
  });

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);

  await ctx.waitForPage(
    "document.body.innerText.includes('No passkey is set up yet.') && document.querySelector('form[aria-label=\"Add a passkey\"] fieldset')?.disabled === false",
  );

  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(1) input');
  await ctx.view.type('Phone');
  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(2) input');
  await ctx.view.type(mockPasskeyCode);
  await ctx.view.click('form[aria-label="Add a passkey"] button[type=submit]');
  await ctx.waitForPage(`document.querySelector('li[aria-label="Phone"]') !== null`);
  await ctx.view.navigate(`${ctx.appURL}/vault`);

  const clickButton = (name: string) =>
    ctx.view.evaluate(
      `[...document.querySelectorAll('li[aria-label="Forum login"] button')].find((button) => button.textContent === ${JSON.stringify(name)} && !button.disabled)?.click() ?? false`,
    );

  await ctx.waitForPage(
    `[...document.querySelectorAll('li[aria-label="Forum login"] button')].some((button) => button.textContent === 'Lock' && !button.disabled)`,
  );

  await clickButton('Lock');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Forum login"]')?.innerText.includes('Locked') === true`,
  );

  const isLocked = vaultStore.entries.all().map((entry) => entry.isLocked);

  await ctx.waitForPage(
    `[...document.querySelectorAll('li[aria-label="Forum login"] button')].some((button) => button.textContent === 'Reveal password' && !button.disabled)`,
  );

  await clickButton('Reveal password');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Forum login"] output')?.textContent === 'pw-not-real-8'`,
  );

  await clickButton('Unlock');

  await ctx.waitForPage(
    `[...document.querySelectorAll('li[aria-label="Forum login"] button')].some((button) => button.textContent === 'Lock')`,
  );

  expect([isLocked, vaultStore.entries.all().map((entry) => entry.isLocked)]).toStrictEqual([
    [true],
    [false],
  ]);
});
