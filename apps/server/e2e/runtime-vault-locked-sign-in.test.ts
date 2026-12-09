import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import {
  createTestClient,
  makeHasTool,
  runHostCommand,
  startE2ENixie,
} from '@heynixie/server/test-utils';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readModelRequest } from '../src/test-utils/read-model-request';

async function setupTest() {
  const origin = 'https://nixie.example.org';
  const phrase = 'orchard-gate-plum-41';
  const username = 'nix@example.net';

  // the PRF output that the stand-in passkey returns
  const prfOutput = crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' });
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
          const text = await request.text();

          const form = new URLSearchParams(text);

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

  const process = nixie.harness.start();

  const api = await createTestClient(process);

  const client = buildTestClient(api.url, api.token, origin);

  const authenticator = await createTestAuthenticator();
  const issued = await runHostCommand(nixie.configPath, ['passkey-code']);

  const code = issued.stdout.split('\n')[0] ?? '';

  const registration = await client.passkeys.registrationOptions({ code });
  const response = await authenticator.register(registration.options, { origin });

  await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });

  const added = await process.request('addVaultEntry', {
    label: 'library card',
    origin: new URL(`http://pages.test:${String(site.port)}/`).origin,
    username,
    password: phrase,
  });

  invariant(typeof added === 'string', 'the harness names the entry by its account');

  const account = added;

  type Binding = Parameters<typeof client.passkeys.challenge>[0]['for'];

  // The web client's side of the first lock in a vault: one tap makes the lock key pair, with a
  // copy for the passkey and a recovery copy, and the lock itself asks for no passkey.
  const lock = await createTestLockClient();
  const setUp = await client.passkeys.challenge({ for: { kind: 'locked_answer', op: 'set_up' } });

  const salt = setUp.prfSalt ?? '';

  await client.vault.setUpPasskey({
    passkey: await authenticator.assert(setUp.options, { origin }),
    copy: await lock.wrapCopy({ prfOutput, salt, credentialID: authenticator.credentialID }),
    publicKey: lock.publicKey,
    recoveryCopy: await lock.wrapRecoveryCopy({ code: new Uint8Array(32).fill(21), salt }),
  });

  await client.vault.lock({ account });

  // The tap that opens the entry: the passkey's lock copy from the challenge opens the lock private
  // key, which opens the entry key that the challenge carries.
  const openWith = async (active: typeof client, binding: Binding) => {
    const challenge = await active.passkeys.challenge({ for: binding });
    const assertion = await authenticator.assert(challenge.options, { origin });

    const copy = challenge.lock?.copies.find((held) => held.credentialID === assertion.id);

    invariant(
      challenge.lock?.entryKey !== undefined && copy !== undefined,
      'the challenge has the sealed entry key and the passkey its copy',
    );

    const privateKey = await lock.openCopy(copy.wrapped, {
      prfOutput,
      salt,
      credentialID: assertion.id,
    });

    return {
      assertion,
      challenge,
      entryKey: await lock.openEntryKey(challenge.lock.entryKey, privateKey),
    };
  };

  const sign = (binding: Binding) => openWith(client, binding);
  const siteURL = `http://pages.test:${String(site.port)}/`;
  const isTurn = makeHasTool('mcp__nixie__account_sign_in');

  nixie.model.addReplies(
    {
      when: isTurn,
      toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: `${siteURL}login` } },
    },
    {
      when: isTurn,
      toolUse: {
        name: 'mcp__nixie__account_sign_in',
        input: { tab: 't1', account, submit: 'E3' },
      },
    },
    { when: isTurn, text: 'I am signed in.' },
  );

  void process.request('sendMessage', {
    thread: 'conversation',
    text: 'Sign in to the library card in your browser.',
  });

  // The turn opens the browser before it asks to sign in, which took over 5 s on a busy CI runner.
  const item = await waitFor(
    async () => {
      const items = await client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      const [first] = items.items;

      if (first === undefined) {
        throw new Error('no card waits');
      }

      return first;
    },
    { timeoutMs: 10_000 },
  );

  return {
    nixie,
    process,
    client,
    token: api.token,
    authenticator,
    account,
    sign,
    prfOutput,
    lockPrivateKey: lock.privateKey,
    phrase,
    username,
    taken,

    // every attempt of the sign-in starts with a record, whether or not its form reaches the site;
    // the turn's other actions, such as its log, start attempts of their own
    readAttemptCount: async () => {
      const records = await nixie.readRecords();

      return records.filter(
        (record) =>
          record.kind === 'action.attempt_started' &&
          record.payload['actionID'] === item.proposal.proposalID,
      ).length;
    },
    siteURL,
    item,
    origin,

    // Approves the sign-in, stops nixie before the attempt starts, and starts it again, so the
    // approved action waits for a fresh tap
    holdAfterRestart: async () => {
      await nixie.waitForQueueCheck();
      await process.request('arm', { point: 'claim.after', kind: 'action' });

      const tap = await sign({
        kind: 'locked_answer',
        op: 'answer',
        proposalID: item.proposal.proposalID,
        actionHash: item.proposal.actionHash,
      });

      await client.approvals.answerProposal({
        proposalID: item.proposal.proposalID,
        actionHash: item.proposal.actionHash,
        choice: 'approve',
        clientActionID: crypto.randomUUID(),
        passkey: tap.assertion,
        entryKey: tap.entryKey,
      });

      await process.waitForArrival('claim.after');
      await process.kill();

      const restarted = nixie.harness.start();

      const again = await createTestClient(restarted, { token: api.token });

      const restartedClient = buildTestClient(again.url, again.token, origin);

      await restarted.ready;

      await nixie.harness.advance(61_000, { settle: true, settleTimeoutMs: 10_000 });

      const held = await waitFor(async () => {
        const items = await restartedClient.approvals.listItems();

        expect(items.lockedHolds).toHaveLength(1);

        return items.lockedHolds;
      });

      return {
        client: restartedClient,
        held,
        openResume: () =>
          openWith(restartedClient, {
            kind: 'locked_answer',
            op: 'resume',
            actionID: item.proposal.proposalID,
          }),
      };
    },
  };
}

test('it signs in on a locked entry with a fresh tap, and the password, the PRF output, the lock private key and the entry key reach no result, record, log or file', async () => {
  const ctx = await setupTest();

  const item = ctx.item;

  const tap = await ctx.sign({
    kind: 'locked_answer',
    op: 'answer',
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
  });

  await ctx.client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: tap.assertion,
    entryKey: tap.entryKey,
  });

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

  const everyRecord = await ctx.nixie.readRecords();

  const records = everyRecord.map((record) => JSON.stringify(record));
  const serverLog = ctx.process.readOutput();

  const files = await ctx.nixie.readDataFiles();

  await ctx.process.kill();

  const holders = [
    ...requests.map((text, index) => [`model request ${String(index)}`, text] as const),
    ...records.map((text, index) => [`record ${String(index)}`, text] as const),
    ['server log', serverLog] as const,
    ...files.map((file) => [`file ${file.name}`, file.text] as const),
  ]
    .filter(([, text]) =>
      [ctx.phrase, ctx.prfOutput, ctx.lockPrivateKey, tap.entryKey].some((secret) =>
        text.includes(secret),
      ),
    )
    .map(([name]) => name);

  expect({
    isFreshTap: item.isFreshTap,
    cause: item.proposal.cause,
    status: outcome.payload['status'],
    signIn,
    taken: ctx.taken,
    holders,
  }).toStrictEqual({
    isFreshTap: true,
    cause: 'always_ask',
    status: 'done',
    signIn: {
      status: 'signed_in',
      tab: 't1',
      url: `${ctx.siteURL}account`,
      fields: ['email', 'password'],
      part: 1,
      parts: 1,
      text: `Your account\n\nSigned in. Your password is [vault password removed: ${ctx.account}].`,
    },
    taken: [ctx.username],
    holders: [],
  });
});

test('it refuses the answer with no entry key, and the sign-in fills nothing', async () => {
  const ctx = await setupTest();

  const item = ctx.item;

  const tap = await ctx.sign({
    kind: 'locked_answer',
    op: 'answer',
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
  });

  const answered = ctx.client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: tap.assertion,
  });

  await Promise.allSettled([answered]);

  expect(answered).rejects.toMatchObject({ code: 'KEY_MISMATCH' });

  expect({
    taken: ctx.taken,
    attempts: await ctx.readAttemptCount(),
  }).toStrictEqual({ taken: [], attempts: 0 });
});

test('it never lets an open passkey window, a batch or a host command approve the sign-in, and its card offers no always allow', async () => {
  const ctx = await setupTest();

  const item = ctx.item;

  // the tap that made the lock key pair came moments ago
  const batch = await ctx.client.approvals.answerProposals({
    answers: [
      {
        proposalID: item.proposal.proposalID,
        actionHash: item.proposal.actionHash,
        choice: 'approve',
        clientActionID: crypto.randomUUID(),
      },
    ],
  });

  const windowed = await ctx.client.passkeys.window({
    for: {
      kind: 'locked_answer',
      op: 'answer',
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
    },
  });

  await ctx.process.request('approveSignIn', null);

  const after = await ctx.client.approvals.listItems();

  expect({
    batch: batch.results,
    isWindowOpen: windowed.isOpen,
    choices: item.choices,
    passkeyChoices: item.passkeyChoices,
    isPending: after.items.map((entry) => entry.proposal.state),
    taken: ctx.taken,
  }).toStrictEqual({
    batch: [{ proposalID: item.proposal.proposalID, error: 'PASSKEY_REQUIRED' }],
    isWindowOpen: false,
    choices: ['approve', 'defer', 'decline'],
    passkeyChoices: ['approve'],
    isPending: ['pending'],
    taken: [],
  });
});

test.each([
  {
    title: 'an assertion for another proposal',
    proposalID: 'another-proposal',
    entryKey: null,
    code: 'PASSKEY_FAILED',
  },
  {
    title: 'a key that does not open the entry',
    proposalID: null,
    entryKey: new Uint8Array(32).fill(9).toBase64({ alphabet: 'base64url', omitPadding: true }),
    code: 'KEY_MISMATCH',
  },
] as const)('it refuses the answer with $title and reads no secret', async (row) => {
  const ctx = await setupTest();

  const item = ctx.item;

  const tap = await ctx.sign({
    kind: 'locked_answer',
    op: 'answer',
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
  });

  const challenge = await ctx.client.passkeys.challenge({
    for: {
      kind: 'locked_answer',
      op: 'answer',
      proposalID: row.proposalID ?? item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
    },
  });

  const answered = ctx.client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: await ctx.authenticator.assert(challenge.options, { origin: ctx.origin }),
    entryKey: row.entryKey ?? tap.entryKey,
  });

  await Promise.allSettled([answered]);

  expect(answered).rejects.toMatchObject({ code: row.code });

  expect({
    taken: ctx.taken,
    attempts: await ctx.readAttemptCount(),
  }).toStrictEqual({ taken: [], attempts: 0 });
});

test('it holds an approved sign-in for a fresh tap after a restart, and a tap with the entry key releases it', async () => {
  const ctx = await setupTest();

  const item = ctx.item;

  const restarted = await ctx.holdAfterRestart();
  const resume = await restarted.openResume();

  await restarted.client.approvals.answerLockedHold({
    actionID: item.proposal.proposalID,
    clientActionID: crypto.randomUUID(),
    passkey: resume.assertion,
    entryKey: resume.entryKey,
  });

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'account.sign_in',
  );

  const after = await restarted.client.approvals.listItems();

  expect({
    held: restarted.held.map((entry) => entry.action.actionID),
    hasSalt: resume.challenge.prfSalt !== undefined,
    outcome: outcome.payload['status'],
    stillHeld: after.lockedHolds,
    attempts: await ctx.readAttemptCount(),
  }).toStrictEqual({
    held: [item.proposal.proposalID],
    hasSalt: true,
    outcome: 'failed',
    stillHeld: [],
    attempts: 1,
  });
});

test('it refuses the tap that resumes a held sign-in after the entry changed since the approval', async () => {
  const ctx = await setupTest();

  const item = ctx.item;

  const restarted = await ctx.holdAfterRestart();

  const signWrite = async (request: Parameters<typeof ctx.client.passkeys.challenge>[0]['for']) => {
    const challenge = await restarted.client.passkeys.challenge({ for: request });

    return ctx.authenticator.assert(challenge.options, { origin: ctx.origin });
  };

  await restarted.client.vault.groups.add({
    name: 'club',
    passkey: await signWrite({ kind: 'vault_write', request: { op: 'group_add', name: 'club' } }),
  });

  await restarted.client.vault.update({
    account: ctx.account,
    group: 'club',
    passkey: await signWrite({
      kind: 'vault_write',
      request: { op: 'update', fields: { account: ctx.account, group: 'club' } },
    }),
  });

  const resume = await restarted.openResume();

  const answered = restarted.client.approvals.answerLockedHold({
    actionID: item.proposal.proposalID,
    clientActionID: crypto.randomUUID(),
    passkey: resume.assertion,
    entryKey: resume.entryKey,
  });

  await Promise.allSettled([answered]);

  expect(answered).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { reason: 'entry_changed' },
  });

  expect({
    taken: ctx.taken,
    attempts: await ctx.readAttemptCount(),
  }).toStrictEqual({ taken: [], attempts: 0 });
});
