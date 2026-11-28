import { expect, test } from 'bun:test';
import { waitForPage } from '@heynixie/web/test-utils';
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
    "document.querySelector('input[autocomplete=\"one-time-code\"]:enabled') !== null && document.querySelector('button[type=submit]:enabled') !== null",
  );

  await ctx.view.click('input[autocomplete="one-time-code"]');
  await ctx.view.cdp('Input.insertText', { text: ctx.enrolmentCode });
  await ctx.view.click('label:nth-of-type(2) input');
  await ctx.view.cdp('Input.insertText', { text: 'hallway tablet' });
  await ctx.view.click('button[type=submit]');

  await waitForPage(ctx.view, "document.querySelector('textarea[aria-label=Message]') !== null");

  await ctx.view.navigate(`${ctx.appURL}/`);

  const page: unknown = await ctx.view.evaluate(
    "({ hasComposer: document.querySelector('textarea[aria-label=Message]') !== null, hasEnrolForm: document.body.innerText.includes('Enrol this browser') })",
  );

  expect(page).toStrictEqual({ hasComposer: true, hasEnrolForm: false });
});
