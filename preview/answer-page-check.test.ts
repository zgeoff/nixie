import { expect, onTestFinished, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { startServedJourney } from '../apps/nixie/src/test-utils/start-served-journey.ts';
import { writeInstalledStore } from '../apps/nixie/src/test-utils/write-installed-store.ts';
import { answerPageCheck } from './answer-page-check.ts';

async function setupTest() {
  const store = await writeInstalledStore(createTempDir('preview-sign-in').path);
  const journey = await startServedJourney(store, 0);

  onTestFinished(async () => {
    await journey.stop();
  });

  const codes: string[] = [];

  const nixie = {
    url: journey.url,
    issueCode: async () => {
      const code = await journey.issueCode();

      codes.push(code);

      return code;
    },
  };

  return {
    codes,

    // asks for a page as the preview's proxy does, with the browser's cookies
    openPage: async (cookie: string | null) => {
      const headers = cookie === null ? undefined : { cookie };

      const answer = await answerPageCheck(
        new Request('http://127.0.0.1:8083/sign-in', { headers }),
        nixie,
      );

      return { status: answer.status, cookies: answer.headers.getSetCookie() };
    },

    // what nixie says to a page that holds the cookie
    readSession: (cookie: string) =>
      fetch(`${journey.url}/rpc/session/current`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-nixie-client': 'test', cookie },
        body: '{"json":{}}',
      }),
  };
}

test.each([
  { name: 'has no cookie', cookie: null },
  { name: 'holds a cookie of an earlier build', cookie: 'nixie_session=pressed-fern' },
])('it signs in a browser that $name, with the cookie nixie sets', async (row) => {
  const ctx = await setupTest();
  const opened = await ctx.openPage(row.cookie);

  expect(opened).toStrictEqual({
    status: 200,
    cookies: [
      expect.stringMatching(
        /^nixie_session=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=\d+$/u,
      ),
    ],
  });

  const session = await ctx.readSession(opened.cookies.join('; '));

  expect(session.status).toBe(200);
});

test('it keeps the session of a browser that is signed in', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage(null);
  const again = await ctx.openPage(first.cookies.join('; '));

  expect({ again, issued: ctx.codes.length }).toStrictEqual({
    again: { status: 200, cookies: [] },
    issued: 1,
  });
});
