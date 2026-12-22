import { expect, onTestFinished, test } from 'bun:test';
import { createTestClient, makeHasTool, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { readModelRequest } from '../src/test-utils/read-model-request';

async function setupTest() {
  const username = 'nix@example.net';

  // the password of each form the site took, in order
  const taken: string[] = [];

  const site = Bun.serve({
    port: 0,
    routes: {
      '/join': {
        GET: () =>
          new Response(
            '<h1>Garden forum sign-up</h1><form method="post" action="/join"><label>Email address <input name="email" type="email"></label><label>Password <input name="password" type="password" autocomplete="new-password"></label><label>Repeat the password <input name="again" type="password" autocomplete="new-password"></label><button type="submit">Join</button></form>',
            { headers: { 'content-type': 'text/html' } },
          ),
        POST: async (request) => {
          const body = await request.text();

          const form = new URLSearchParams(body);

          const password = form.get('password') ?? '';

          if (form.get('email') !== username || password === '' || password !== form.get('again')) {
            return new Response('<h1>Sign-up failed</h1>', {
              status: 400,
              headers: { 'content-type': 'text/html' },
            });
          }

          taken.push(password);

          return new Response(null, { status: 303, headers: { location: '/welcome' } });
        },
      },
      '/welcome': () =>
        new Response(
          `<h1>Welcome</h1><p>Your account is ready. Your password is ${taken.at(-1) ?? ''}.</p>`,
          { headers: { 'content-type': 'text/html' } },
        ),
    },
  });

  onTestFinished(() => site.stop(true));

  const nixie = await startE2ENixie({ extraConfig: ['vault: {}'] });

  return {
    nixie,
    siteURL: `http://pages.test:${String(site.port)}/`,
    username,
    taken,
    isTurn: makeHasTool('mcp__nixie__account_sign_up'),
  };
}

test('it signs up on the page, and the made password reaches no model request, record, server log or file', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  const api = await createTestClient(process);

  ctx.nixie.model.addReplies(
    {
      when: ctx.isTurn,
      toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: `${ctx.siteURL}join` } },
    },
    {
      when: ctx.isTurn,
      toolUse: {
        name: 'mcp__nixie__account_sign_up',
        input: { tab: 't1', label: 'garden forum', username: ctx.username, submit: 'E4' },
      },
    },
    { when: ctx.isTurn, text: 'I am signed up.' },
  );

  ignoreRejection(
    process.request('sendMessage', {
      thread: 'conversation',
      text: 'Sign up for the garden forum in your browser.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  // The turn opens the browser before it asks to sign up, which took over 5 s on a busy CI runner.
  await waitFor(
    async () => {
      const items = await api.client.approvals.listItems();

      expect(items.items).toHaveLength(1);
    },
    { timeoutMs: 10_000 },
  );

  await process.request('approveSignIn', null);

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'account.sign_up',
  );

  const signUp = await waitFor(() => {
    const results = ctx.nixie.model.requests
      .map((request) => readModelRequest(request.body).readSettledResult('account.sign_up'))
      .filter((result) => result !== null);

    expect(results).not.toHaveLength(0);

    return results.at(-1);
  });

  const entries = await api.client.vault.list();

  const requests = ctx.nixie.model.requests.map((request) => JSON.stringify(request.body));

  const stored = await ctx.nixie.readRecords();

  const records = stored.map((record) => JSON.stringify(record));
  const serverLog = process.readOutput();

  const files = await ctx.nixie.readDataFiles();

  await process.kill();

  const [password] = ctx.taken;

  const holders = [
    ...requests.map((text, index) => [`model request ${String(index)}`, text] as const),
    ...records.map((text, index) => [`record ${String(index)}`, text] as const),
    ['server log', serverLog] as const,
    ...files.map((file) => [`file ${file.name}`, file.text] as const),
  ]
    .filter(([, text]) => text.includes(password ?? 'no password was taken'))
    .map(([name]) => name);

  expect({
    status: outcome.payload['status'],
    signUp: { status: signUp?.['status'], state: signUp?.['state'], text: signUp?.['text'] },
    passwordLength: password?.length,
    entries: entries.entries.map((entry) => [entry.label, entry.state, entry.isAssistantOwned]),
    holders,
  }).toStrictEqual({
    status: 'done',
    signUp: {
      status: 'signed_in',
      state: 'ready',
      text: `Welcome\n\nYour account is ready. Your password is [vault password removed: ${entries.entries[0]?.account}].`,
    },
    passwordLength: 24,
    entries: [['garden forum', 'ready', true]],
    holders: [],
  });
});
