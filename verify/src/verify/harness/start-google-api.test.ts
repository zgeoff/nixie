import { expect, onTestFinished, test } from 'bun:test';
import { startGoogleAPI } from './start-google-api.ts';

function setupTest() {
  const api = startGoogleAPI(() => Date.parse('2027-03-04T09:00:00Z'));

  onTestFinished(api.stop);

  const asked = new URLSearchParams({
    redirect_uri: 'http://127.0.0.1:4000/sign-in/return',
    state: 'state-1',
    scope: 'openid',
  });

  return {
    api,
    openPage: async () => {
      const page = await fetch(`${api.pageURL}/o/oauth2/v2/auth?${asked.toString()}`);

      return page.text();
    },

    // Presses a button of the page, and gives where the browser goes next.
    choose: async (choice: string) => {
      const query = new URLSearchParams([...asked, ['choice', choice]]);

      const answer = await fetch(`${api.pageURL}/o/oauth2/v2/auth?${query.toString()}`, {
        redirect: 'manual',
      });

      const back = new URL(answer.headers.get('location') ?? '');

      return { page: back.origin + back.pathname, query: Object.fromEntries(back.searchParams) };
    },
  };
}

test('it asks which of the invented accounts nixie may use', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage();

  expect(page.match(/(?<=<button[^>]*>)[^<]+/gu)).toStrictEqual([
    'Allow fern@example.org',
    'Allow moss@example.org',
    'Cancel',
  ]);
});

test('it sends the browser back with a code that nixie can use at the stand-in', async () => {
  const ctx = setupTest();

  const back = await ctx.choose('moss@example.org');

  const token = await fetch(
    new URL('token', `${ctx.api.standIns['https://oauth2.googleapis.com']}/`),
    {
      method: 'POST',
      body: new URLSearchParams({ code: back.query['code'] ?? '', client_id: 'greenhouse' }),
    },
  );

  expect({ back, status: token.status }).toStrictEqual({
    back: {
      page: 'http://127.0.0.1:4000/sign-in/return',
      query: { state: 'state-1', code: expect.any(String), iss: 'https://accounts.google.com' },
    },
    status: 200,
  });
});

test('it sends the browser back with a refusal when the user cancels', async () => {
  const ctx = setupTest();

  const back = await ctx.choose('cancel');

  expect(back).toStrictEqual({
    page: 'http://127.0.0.1:4000/sign-in/return',
    query: { error: 'access_denied', state: 'state-1', iss: 'https://accounts.google.com' },
  });
});
