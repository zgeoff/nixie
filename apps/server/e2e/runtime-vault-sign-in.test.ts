import { expect, onTestFinished, test } from 'bun:test';
import { createTestClient, makeHasTool, startE2ENixie } from '@heynixie/server/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readModelRequest } from '../src/test-utils/read-model-request';

async function setupTest() {
  const phrase = 'orchard-gate-plum-41';
  const username = 'nix@example.net';

  // the email of each form the site took, in order
  const taken: string[] = [];

  const site = Bun.serve({
    port: 0,
    routes: {
      '/login': {
        GET: () =>
          new Response(
            '<h1>Library sign-in</h1><form method="post" action="/login"><label>Email address <input name="email" type="email"></label><label>Password <input name="password" type="password"></label><button type="submit">Sign in</button></form>',
            { headers: { 'content-type': 'text/html' } },
          ),
        POST: async (request) => {
          const body = await request.text();

          const form = new URLSearchParams(body);

          if (form.get('password') === phrase && form.get('email') === username) {
            taken.push(username);

            return new Response(null, { status: 303, headers: { location: '/account' } });
          }

          return new Response('<h1>Sign-in failed</h1>', {
            status: 401,
            headers: { 'content-type': 'text/html' },
          });
        },
      },
      '/account': () =>
        new Response(`<h1>Your account</h1><p>Signed in. Your password is ${phrase}.</p>`, {
          headers: { 'content-type': 'text/html' },
        }),
    },
  });

  onTestFinished(() => site.stop(true));

  const nixie = await startE2ENixie({ extraConfig: ['vault: {}'] });

  const siteURL = `http://pages.test:${String(site.port)}/`;

  return {
    nixie,
    siteURL,
    phrase,
    username,
    taken,
    isTurn: makeHasTool('mcp__nixie__account_sign_in'),
  };
}

test('it signs in to the page, and the password reaches no model request, record, server log or file', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  const api = await createTestClient(process);

  const account = await process.request('addVaultEntry', {
    label: 'library card',
    origin: new URL(ctx.siteURL).origin,
    username: ctx.username,
    password: ctx.phrase,
  });

  invariant(typeof account === 'string', 'the harness returns the account short ID');

  ctx.nixie.model.addReplies(
    {
      when: ctx.isTurn,
      toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: `${ctx.siteURL}login` } },
    },
    {
      when: ctx.isTurn,
      toolUse: {
        name: 'mcp__nixie__account_sign_in',
        input: { tab: 't1', account, submit: 'E3' },
      },
    },
    { when: ctx.isTurn, text: 'I am signed in.' },
  );

  void process.request('sendMessage', {
    thread: 'conversation',
    text: 'Sign in to the library card in your browser.',
  });

  await waitFor(() => {
    const requests = ctx.nixie.model.requests.map((request) => JSON.stringify(request.body));

    expect(requests.some((text) => text.includes('Library sign-in'))).toBeTrue();
  });

  await waitFor(async () => {
    const items = await api.client.approvals.listItems();

    expect(items.items).toHaveLength(1);
  });

  await process.request('approveSignIn', null);

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'account.sign_in',
  );

  const signIn = await waitFor(() => {
    const results = ctx.nixie.model.requests
      .map((request) => readModelRequest(request.body).readSettledResult('account.sign_in'))
      .filter((result) => result !== null);

    expect(results).not.toHaveLength(0);

    return results.at(-1);
  });

  const requests = ctx.nixie.model.requests.map((request) => JSON.stringify(request.body));

  const stored = await ctx.nixie.readRecords();

  const records = stored.map((record) => JSON.stringify(record));
  const serverLog = process.readOutput();

  const files = await ctx.nixie.readDataFiles();

  await process.kill();

  const holders = [
    ...requests.map((text, index) => [`model request ${String(index)}`, text] as const),
    ...records.map((text, index) => [`record ${String(index)}`, text] as const),
    ['server log', serverLog] as const,
    ...files.map((file) => [`file ${file.name}`, file.text] as const),
  ]
    .filter(([, text]) => text.includes(ctx.phrase))
    .map(([name]) => name);

  expect({
    status: outcome.payload['status'],
    signIn,
    taken: ctx.taken,
    holders,
  }).toStrictEqual({
    status: 'done',
    signIn: {
      status: 'signed_in',
      tab: 't1',
      url: `${ctx.siteURL}account`,
      fields: ['email', 'password'],
      part: 1,
      parts: 1,
      text: `Your account\n\nSigned in. Your password is [vault password removed: ${account}].`,
    },
    taken: [ctx.username],
    holders: [],
  });
});

test('it refuses a sign-in to an account no entry holds and writes no card', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  const api = await createTestClient(process);

  ctx.nixie.model.addReplies(
    {
      when: ctx.isTurn,
      toolUse: {
        name: 'mcp__nixie__account_sign_in',
        input: { tab: 't1', account: 'nosuchacct', submit: 'E3' },
      },
    },
    { when: ctx.isTurn, text: 'There is no such account.' },
  );

  void process.request('sendMessage', {
    thread: 'conversation',
    text: 'Sign in to the library card in your browser.',
  });

  await waitFor(() => {
    const refusals = ctx.nixie.model.requests.map((request) => JSON.stringify(request.body));

    expect(refusals.some((text) => text.includes('UNKNOWN_ACCOUNT'))).toBeTrue();
  });

  const items = await api.client.approvals.listItems();

  expect(items.items).toStrictEqual([]);
});
