import { expect, onTestFinished, test } from 'bun:test';
import { z } from 'zod';
import { mockPasskeyCode } from '../test-utils/mocks/passkey-rows';
import { store } from '../test-utils/mocks/store';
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

  return {
    api,
    session,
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

test('it registers a passkey with a host code, lists it, and the authenticator holds the credential', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);

  // The server render holds the list and the form, so the form shows before React listens. The
  // controls turn enabled once it does, and text typed before then is lost.
  await ctx.waitForPage(
    "document.body.innerText.includes('No passkey is set up yet.') && document.querySelector('form[aria-label=\"Add a passkey\"] fieldset')?.disabled === false",
  );

  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(1) input');
  await ctx.view.type('Phone');
  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(2) input');
  await ctx.view.type(mockPasskeyCode);
  await ctx.view.click('form[aria-label="Add a passkey"] button[type=submit]');
  await ctx.waitForPage(`document.querySelector('li[aria-label="Phone"]') !== null`);

  expect([
    store.passkeyRows.all().map((row) => row.label),
    await ctx.countCredentials(),
  ]).toStrictEqual([['Phone'], 1]);
});

test('it keeps the client covered across a reload until the registered passkey opens it', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);

  await ctx.waitForPage(
    `document.querySelector('form[aria-label="Add a passkey"] fieldset')?.disabled===false`,
  );

  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(2) input');
  await ctx.view.type(mockPasskeyCode);
  await ctx.view.click('form[aria-label="Add a passkey"] button[type=submit]');
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);
  await ctx.view.click('button[name="lock-now"]');
  await ctx.waitForPage(`document.querySelector('button[name="unlock"]')!==null`);
  await ctx.view.navigate(`${ctx.appURL}/passkeys`);

  await ctx.waitForPage(
    `document.querySelector('button[name="unlock"]')!==null && !document.querySelector('form[aria-label="Add a passkey"]')`,
  );

  await ctx.view.click('button[name="unlock"]');
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);

  const minutes = await ctx.view.evaluate(
    `document.querySelector('input[name="idle-minutes"]').value`,
  );

  expect(minutes).toBe('5');
});

test('it covers an offline tab and sends its manual lock when connectivity returns', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({ label: 'Laptop' });
  await ctx.view.navigate(`${ctx.appURL}/passkeys`);
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);
  await ctx.view.cdp('Network.enable');

  await ctx.view.cdp('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });

  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);
  await ctx.view.click('button[name="lock-now"]');

  await ctx.waitForPage(
    `document.body.innerText.includes('Another offline tab')&&!document.querySelector('nav')`,
  );

  await ctx.view.cdp('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  await ctx.waitForPage(`document.querySelector('button[name="unlock"]')!==null`);

  expect(store.sessions.all().map((row) => row.locked)).toStrictEqual([true]);
});

test('it keeps form input when the user switches back before the deadline', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({ label: 'Desk' });

  await store.sessions.update(ctx.session, {
    data(draft) {
      draft.idleMs = 300_000;
      draft.idleUntilMs = Date.now() + 300_000;
    },
  });

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);
  await ctx.waitForPage(`document.querySelector('input[name="idle-minutes"]')!==null`);
  await ctx.view.click('form[aria-label="Add a passkey"] input');
  await ctx.view.type('Guest laptop');
  await ctx.view.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  await ctx.waitForPage(`document.querySelector('input[name="idle-minutes"]')!==null`);

  const label = await ctx.view.evaluate(
    `document.querySelector('form[aria-label="Add a passkey"] input').value`,
  );

  expect(label).toBe('Guest laptop');
});

test('it offers sign-out if the last passkey is revoked just before a lock', async () => {
  const ctx = await setupTest();
  const key = await store.passkeyRows.create({ label: 'Visitor' });

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);

  await store.passkeyRows.update(key, {
    data(draft) {
      draft.revokedAt = new Date();
    },
  });

  await ctx.view.click('button[name="lock-now"]');
  await ctx.waitForPage(`document.querySelector('button[name="sign-out"]')!==null`);

  const visible = await ctx.view.evaluate(`document.body.innerText`);

  expect(visible).toInclude('No registered passkey remains');

  await ctx.view.click('button[name="sign-out"]');
  await ctx.waitForPage(`document.body.innerText.includes('Enrol this browser')`);

  const pending = await ctx.view.evaluate(`localStorage.getItem('nixie-pending-lock')`);

  expect(pending).toBeNull();
});

test('it rechecks a suspended tab on resume and keeps the cover on a history visit', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({ label: 'Study' });
  await ctx.view.navigate(`${ctx.appURL}/passkeys`);
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);
  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.waitForPage(`document.querySelector('button[name="lock-now"]')!==null`);

  await store.sessions.update(ctx.session, {
    data(draft) {
      draft.locked = true;
      draft.lockGeneration += 1;
    },
  });

  await ctx.view.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  await ctx.waitForPage(`document.querySelector('button[name="unlock"]')!==null`);
  await ctx.view.evaluate('history.back()');

  await ctx.waitForPage(
    `location.pathname==='/passkeys'&&document.querySelector('button[name="unlock"]')!==null`,
  );

  const visible = await ctx.view.evaluate(
    `document.querySelector('form[aria-label="Add a passkey"]')===null`,
  );

  expect(visible).toBeTrue();
});

test('it says that a host code is wrong and adds no passkey', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/passkeys`);

  // The server render holds the list and the form, so the form shows before React listens. The
  // controls turn enabled once it does, and text typed before then is lost.
  await ctx.waitForPage(
    "document.body.innerText.includes('No passkey is set up yet.') && document.querySelector('form[aria-label=\"Add a passkey\"] fieldset')?.disabled === false",
  );

  await ctx.view.click('form[aria-label="Add a passkey"] label:nth-of-type(2) input');
  await ctx.view.type('WRONG-CODE1');
  await ctx.view.click('form[aria-label="Add a passkey"] button[type=submit]');
  await ctx.waitForPage(`document.body.innerText.includes('That code is unknown, used or lapsed')`);

  expect([store.passkeyRows.all(), await ctx.countCredentials()]).toStrictEqual([[], 0]);
});

test.each([
  ['an empty list', 0, `document.body.innerText.includes('No passkey is set up yet.')`],
  ['2 passkeys', 2, `document.querySelectorAll('ul[aria-label="Passkeys"] li').length === 2`],
])(
  'it keeps the Add a passkey button where it is when the list loads, with %s',
  async (_name, passkeyCount, loaded) => {
    const ctx = await setupTest();

    const readTop = () =>
      ctx.view.evaluate(
        `document.querySelector('form[aria-label="Add a passkey"] button[type=submit]').getBoundingClientRect().top`,
      );

    await Promise.all(
      Array.from({ length: passkeyCount }, (_item, index) =>
        store.passkeyRows.create({ label: `Phone ${index + 1}` }),
      ),
    );

    // The page paints before a read that takes this long, so it shows where the button sits without
    // the list.
    ctx.api.delayPath('/rpc/passkeys/list', 500);

    await ctx.view.navigate(`${ctx.appURL}/passkeys`);
    await ctx.waitForPage(`document.querySelector('form[aria-label="Add a passkey"]') !== null`);

    const before = await readTop();

    await ctx.waitForPage(loaded);

    const after = await readTop();

    expect(after).toBe(before);
  },
);
