import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import { createTestClient, runHostCommand } from '@heynixie/server/test-utils';
import { setupSignedInBrowser, waitForPage } from '@heynixie/web/test-utils';
import { startWebJourney } from '../src/test-utils/start-web-journey';

function setupTest() {
  return startWebJourney();
}

test('it enrols the browser with the code nixie issued, and keeps it signed in on the next visit', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/`);

  // The form's controls stay disabled until React hydrates the page, and text typed before that is lost
  await waitForPage(
    ctx.view,
    "document.querySelectorAll('form input:enabled').length === 2 && document.querySelector('button[type=submit]:enabled') !== null",
  );

  await ctx.view.click('input[autocomplete="one-time-code"]');
  await ctx.view.cdp('Input.insertText', { text: ctx.enrolmentCode });
  await ctx.view.click('label:nth-of-type(2) input');
  await ctx.view.cdp('Input.insertText', { text: 'hallway tablet' });
  await ctx.view.click('button[type=submit]');

  await waitForPage(ctx.view, "document.querySelector('textarea[aria-label=Message]') !== null");

  await ctx.view.navigate(`${ctx.appURL}/`);

  await waitForPage(ctx.view, "document.querySelector('textarea[aria-label=Message]') !== null");

  const page: unknown = await ctx.view.evaluate(
    "({ hasComposer: document.querySelector('textarea[aria-label=Message]') !== null, hasEnrolForm: document.body.innerText.includes('Enrol this browser') })",
  );

  expect(page).toStrictEqual({ hasComposer: true, hasEnrolForm: false });
});

test('it covers two tabs and Device view, keeps the server locked on reload and permits sign-out', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx.server);

  const origin = 'https://garden.example.org';
  const client = buildTestClient(api.url, api.token, origin);

  const authenticator = await createTestAuthenticator();
  const issued = await runHostCommand(ctx.nixie.configPath, ['passkey-code']);

  const registration = await client.passkeys.registrationOptions({
    code: issued.stdout.split('\n')[0] ?? '',
  });

  const response = await authenticator.register(registration.options, { origin });

  await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });

  await setupSignedInBrowser(ctx.view, { appURL: ctx.appURL, token: api.token });

  const second = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    second.close();
  });

  await second.navigate(`${ctx.appURL}/device-view`);

  const ready = `document.querySelector('button[name="lock-now"]')!==null`;
  const covered = `document.querySelector('button[name="unlock"]')!==null&&!document.querySelector('textarea')&&!document.querySelector('nav')`;

  await waitForPage(ctx.view, ready);
  await waitForPage(second, ready);

  await ctx.view.click('button[name="lock-now"]');

  await waitForPage(ctx.view, covered);
  await waitForPage(second, covered);

  await second.navigate(`${ctx.appURL}/`);

  await waitForPage(second, covered);

  const state = await client.sessions.lockState();

  expect(state.locked).toBe(true);

  const listing = client.sessions.list();

  await Promise.allSettled([listing]);

  await expect(listing).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

  await second.navigate(`${ctx.appURL}/device`);

  await waitForPage(second, covered);

  await ctx.view.click('button[name="sign-out"]');

  await waitForPage(ctx.view, `document.body.innerText.includes('Enrol this browser')`);

  const after = client.sessions.lockState();

  await Promise.allSettled([after]);

  await expect(after).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
