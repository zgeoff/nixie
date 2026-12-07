import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
  const card = { number: '4929111122223333', expiry: '12/31', code: '58173' };

  // the form body of each payment that the checkout took
  const taken: string[] = [];
  const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };

  const page = (total: string, script = '') =>
    new Response(
      `<h1>Checkout</h1><p id="t">Order total: ${total}</p>${script}<form method="post" action="/pay"><input name="n" autocomplete="cc-number"><input name="e" autocomplete="cc-exp"><input name="c" autocomplete="cc-csc"><button type="submit">Pay</button></form>`,
      html,
    );

  const site = Bun.serve({
    port: 0,
    routes: {
      '/checkout': () => page('US$8.00'),
      '/dearer': () => page('US$9.00'),
      '/bare': () =>
        new Response(
          '<h1>Checkout</h1><form method="post" action="/pay"><input name="n" autocomplete="cc-number"><input name="e" autocomplete="cc-exp"><input name="c" autocomplete="cc-csc"><button type="submit">Pay</button></form>',
          { headers: { 'content-type': 'text/html; charset=utf-8' } },
        ),
      '/changing': () =>
        page(
          'US$8.00',
          `<script>document.addEventListener('input', () => { document.getElementById('t').textContent = 'Order total: US$12.00'; });</script>`,
        ),
      '/pay': {
        POST: async (request) => {
          const body = await request.text();

          taken.push(body);

          return new Response(null, { status: 303, headers: { location: '/paid' } });
        },
      },
      '/paid': () =>
        new Response('<h1>Thank you</h1><p>Your order is on its way.</p>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    },
  });

  onTestFinished(() => site.stop(true));

  const nixie = await startE2ENixie({ extraConfig: ['vault: {}', 'wallet: {}'] });

  const first = nixie.harness.start();

  const api = await createTestClient(first);

  const client = buildTestClient(api.url, api.token, origin);

  const authenticator = await createTestAuthenticator();
  const issued = await runHostCommand(nixie.configPath, ['passkey-code']);

  const registration = await client.passkeys.registrationOptions({
    code: issued.stdout.split('\n')[0] ?? '',
  });

  await client.passkeys.register({
    clientActionID: crypto.randomUUID(),
    response: await authenticator.register(registration.options, { origin }),
  });

  type Binding = Parameters<typeof client.passkeys.challenge>[0]['for'];

  const signWith = async (active: typeof client, binding: Binding) => {
    const challenge = await active.passkeys.challenge({ for: binding });

    return authenticator.assert(challenge.options, { origin });
  };

  const sign = (binding: Binding) => signWith(client, binding);

  const fields = {
    kind: 'card' as const,
    label: 'garden club card',
    currency: null,
    secret: card,
    frameOrigins: [],
  };

  const added = await client.vault.add({
    ...fields,
    passkey: await sign({ kind: 'vault_write', request: { op: 'add', fields } }),
  });

  const account = added.account;

  // the PRF output that the stand-in passkey returns
  const prfOutput = crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' });
  const prf = { credentialID: authenticator.credentialID, output: prfOutput };
  const siteURL = `http://pages.test:${String(site.port)}/`;
  const isTurn = makeHasTool('mcp__nixie__wallet_pay');

  // Writes a rule that lifts a purchase of at most 20 dollars on the card's budget, and starts nixie
  // again, because the definitions seed when nixie starts
  const lift = async () => {
    await first.kill();

    await mkdir(join(nixie.directory, 'definitions', 'rules'), { recursive: true });

    await writeFile(
      join(nixie.directory, 'definitions', 'rules', 'card-purchases.yaml'),
      [
        'lift-card-purchases:',
        '  outcome: allow',
        '  tools:',
        '    - wallet.pay',
        '  destinations:',
        '    - pages.test*',
        '  lift:',
        '    perAction: 20',
        `    budget: card-${account}`,
        '',
      ].join('\n'),
    );

    const second = nixie.harness.start();

    const again = await createTestClient(second, { token: api.token });

    await second.ready;

    const restarted = buildTestClient(again.url, again.token, origin);

    return {
      process: second,
      client: restarted,
      sign: (binding: Binding) => signWith(restarted, binding),
    };
  };

  const pay = (path: string, extra: Record<string, unknown> = {}) => {
    nixie.model.addReplies(
      {
        when: isTurn,
        toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: `${siteURL}${path}` } },
      },
      {
        when: isTurn,
        toolUse: {
          name: 'mcp__nixie__wallet_pay',
          input: {
            tab: 't1',
            amount: { value: '8.00', currency: 'USD' },
            item: 'one font licence',
            submit: 'E4',
            ...extra,
          },
        },
      },
      { when: isTurn, text: 'Paid.' },
    );
  };

  const readPayResult = () =>
    waitFor(() => {
      const results = nixie.model.requests
        .map((request) => readModelRequest(request.body).readSettledResult('wallet.pay'))
        .filter((result) => result !== null);

      expect(results).not.toHaveLength(0);

      return results.at(-1);
    });

  // everything that nixie wrote or sent that must hold no part of the card
  const readCardPlaces = async (
    process: Pick<typeof first, 'readOutput'>,
    keys: readonly string[] = [],
  ) => {
    const requests = nixie.model.requests.map((request) => JSON.stringify(request.body));

    const written = await nixie.readRecords();

    const records = written.map((record) => JSON.stringify(record));

    const files = await nixie.readDataFiles();

    return [
      ...requests.map((text, index) => [`model request ${String(index)}`, text] as const),
      ...records.map((text, index) => [`record ${String(index)}`, text] as const),
      ['server log', process.readOutput()] as const,
      ...files.map((file) => [`file ${file.name}`, file.text] as const),
    ]
      .filter(([, text]) =>
        [card.number, card.code, prfOutput, ...keys].some((secret) => text.includes(secret)),
      )
      .map(([name]) => name);
  };

  return {
    nixie,
    first,
    client,
    card,
    account,
    sign,
    taken,
    siteURL,
    lift,
    prf,
    prfOutput,

    // Locks the card as the web client's first lock in a vault does: one tap makes the lock key
    // pair, and the lock itself asks for no passkey. It returns the tap that opens the card.
    lock: async () => {
      const lock = await createTestLockClient();

      const setUp = await client.passkeys.challenge({
        for: { kind: 'locked_answer', op: 'set_up' },
      });

      const wrap = {
        prfOutput,
        salt: setUp.prfSalt ?? '',
        credentialID: authenticator.credentialID,
      };

      await client.vault.setUpPasskey({
        passkey: await authenticator.assert(setUp.options, { origin }),
        copy: await lock.wrapCopy(wrap),
        publicKey: lock.publicKey,
        recoveryCopy: await lock.wrapRecoveryCopy({
          code: new Uint8Array(32).fill(21),
          salt: wrap.salt,
        }),
      });

      await client.vault.lock({ account });

      return {
        open: async (active: typeof client, binding: Binding) => {
          const challenge = await active.passkeys.challenge({ for: binding });
          const passkey = await authenticator.assert(challenge.options, { origin });

          const copy = challenge.lock?.copies.find((held) => held.credentialID === passkey.id);

          invariant(
            challenge.lock?.entryKey !== undefined && copy !== undefined,
            'the challenge has the sealed entry key and the passkey its copy',
          );

          const privateKey = await lock.openCopy(copy.wrapped, wrap);

          return {
            passkey,
            entryKey: await lock.openEntryKey(challenge.lock.entryKey, privateKey),
          };
        },
      };
    },
    pay,
    readPayResult,
    readCardPlaces,
    readLedger: async () => {
      const ledger = await runHostCommand(nixie.configPath, [
        'budgets',
        'ledger',
        `card-${account}`,
      ]);

      return ledger.stdout;
    },
  };
}

test('it pays on a lift when the page total matches, and no part of the card reaches a result, record, log or file', async () => {
  const ctx = await setupTest();
  const lifted = await ctx.lift();

  ctx.pay('checkout');

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Buy the font licence with the club card.',
  });

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const result = await ctx.readPayResult();
  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');
  const ledger = await ctx.readLedger();
  const holders = await ctx.readCardPlaces(lifted.process);

  await lifted.process.kill();

  expect({
    status: outcome.payload['status'],
    result,
    recorded: recorded.payload['approval'],
    posted: ctx.taken,
    charged: ledger.includes('8000000'),
    holders,
  }).toStrictEqual({
    status: 'done',
    result: {
      status: 'paid',
      purchase: expect.any(String),
      merchant: expect.stringContaining('pages.test'),
      pageTotal: '8.00 USD',
      charged: '8.00 USD',
      tab: 't1',
      url: `${ctx.siteURL}paid`,
      text: 'Thank you\n\nYour order is on its way.',
    },
    recorded: 'lift',
    posted: [`n=${ctx.card.number}&e=${encodeURIComponent(ctx.card.expiry)}&c=${ctx.card.code}`],
    charged: true,
    holders: [],
  });
});

test.each([
  { name: 'differs from the declared amount', path: 'dearer' },
  { name: 'is missing', path: 'bare' },
] as const)('it asks the user when the page total $name, and fills nothing', async (row) => {
  const ctx = await setupTest();
  const lifted = await ctx.lift();

  ctx.pay(row.path);

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Buy the font licence with the club card.',
  });

  const item = await waitFor(
    async () => {
      const items = await lifted.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  await lifted.process.kill();

  expect({
    body: item?.body?.fields?.['page total'],
    posted: ctx.taken,
  }).toStrictEqual({
    body: row.path === 'dearer' ? expect.stringContaining('differs') : 'no total found',
    posted: [],
  });
});

test('it refuses TOTAL_CHANGED when the total moves after the fill, clicks nothing and gives the charge back', async () => {
  const ctx = await setupTest();
  const lifted = await ctx.lift();

  ctx.pay('changing');

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Buy the font licence with the club card.',
  });

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const ledger = await ctx.readLedger();

  await lifted.process.kill();

  expect({
    status: outcome.payload['status'],
    posted: ctx.taken,
    isCredited: ledger.includes('"isCredited":true') && ledger.includes('"spentMicros":0'),
  }).toStrictEqual({ status: 'failed', posted: [], isCredited: true });
});

test('it asks for a passkey and pays on one approval of a purchase the lift does not cover', async () => {
  const ctx = await setupTest();

  ctx.pay('checkout');

  void ctx.first.request('sendMessage', {
    thread: 'conversation',
    text: 'Buy the font licence with the club card.',
  });

  const item = await waitFor(
    async () => {
      const items = await ctx.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  await ctx.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: await ctx.sign({
      kind: 'answer',
      proposalID: proposal.proposalID,
      actionHash: proposal.actionHash,
      choice: 'approve',
    }),
  });

  const result = await ctx.readPayResult();
  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');
  const holders = await ctx.readCardPlaces(ctx.first);

  await ctx.first.kill();

  expect({
    isFreshTap: item?.isFreshTap,
    status: result?.['status'],
    approval: recorded.payload['approval'] === proposal.proposalID,
    holders,
  }).toStrictEqual({ isFreshTap: false, status: 'paid', approval: true, holders: [] });
});

test('it asks for a fresh tap every time for a purchase that repeats, refuses a batch answer, and pays on each tap', async () => {
  const ctx = await setupTest();
  const lifted = await ctx.lift();

  ctx.pay('checkout', { repeats: 'monthly' });

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Subscribe to the font licence with the club card.',
  });

  const waitForItem = (count: number) =>
    waitFor(
      async () => {
        const items = await lifted.client.approvals.listItems();

        expect(items.items).toHaveLength(count);

        return items.items.at(-1);
      },
      { timeoutMs: 10_000 },
    );

  const answerBatch = (proposalID: string, actionHash: string) =>
    lifted.client.approvals.answerProposals({
      answers: [{ proposalID, actionHash, choice: 'approve', clientActionID: crypto.randomUUID() }],
    });

  const item = await waitForItem(1);

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  const batch = await answerBatch(proposal.proposalID, proposal.actionHash);

  const postedBefore = [...ctx.taken];

  await lifted.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: await lifted.sign({
      kind: 'locked_answer',
      op: 'answer',
      proposalID: proposal.proposalID,
      actionHash: proposal.actionHash,
    }),
    prf: ctx.prf,
  });

  const result = await ctx.readPayResult();

  const recorded = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'purchase.recorded' && record.payload['repeats'] === 'monthly',
  );

  // the passkey window that the first tap opened is still open for this second subscription
  ctx.pay('checkout', { repeats: 'monthly', item: 'one icon pack', tab: 't2' });

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Subscribe to the icon pack with the club card.',
  });

  const next = await waitForItem(1);

  const nextProposal = next?.proposal;

  if (nextProposal === undefined) {
    throw new Error('no second card waits');
  }

  const nextBatch = await answerBatch(nextProposal.proposalID, nextProposal.actionHash);

  const postedAfter = [...ctx.taken];

  await lifted.process.kill();

  expect({
    isFreshTap: item?.isFreshTap,
    choices: item?.choices,
    batch: batch.results,
    postedBefore,
    status: result?.['status'],
    repeats: recorded.payload['repeats'],
    posted: postedAfter,
    nextIsFreshTap: next?.isFreshTap,
    nextBatch: nextBatch.results,
  }).toStrictEqual({
    isFreshTap: true,
    choices: ['approve', 'defer', 'decline'],
    batch: [{ proposalID: proposal.proposalID, error: 'PASSKEY_REQUIRED' }],
    postedBefore: [],
    status: 'paid',
    repeats: 'monthly',
    posted: [`n=${ctx.card.number}&e=${encodeURIComponent(ctx.card.expiry)}&c=${ctx.card.code}`],
    nextIsFreshTap: true,
    nextBatch: [{ proposalID: nextProposal.proposalID, error: 'PASSKEY_REQUIRED' }],
  });
});

test('it asks for a fresh tap on a locked card, refuses a batch answer, and pays on the tap', async () => {
  const ctx = await setupTest();
  const locked = await ctx.lock();
  const lifted = await ctx.lift();

  ctx.pay('checkout');

  void lifted.process.request('sendMessage', {
    thread: 'conversation',
    text: 'Buy the font licence with the club card.',
  });

  const item = await waitFor(
    async () => {
      const items = await lifted.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  const batch = await lifted.client.approvals.answerProposals({
    answers: [
      {
        proposalID: proposal.proposalID,
        actionHash: proposal.actionHash,
        choice: 'approve',
        clientActionID: crypto.randomUUID(),
      },
    ],
  });

  const postedBefore = [...ctx.taken];

  const tap = await locked.open(lifted.client, {
    kind: 'locked_answer',
    op: 'answer',
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
  });

  await lifted.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    ...tap,
  });

  const result = await ctx.readPayResult();
  const holders = await ctx.readCardPlaces(lifted.process, [tap.entryKey]);

  await lifted.process.kill();

  expect({
    isFreshTap: item?.isFreshTap,
    batch: batch.results,
    postedBefore,
    status: result?.['status'],
    holders,
  }).toStrictEqual({
    isFreshTap: true,
    batch: [{ proposalID: proposal.proposalID, error: 'PASSKEY_REQUIRED' }],
    postedBefore: [],
    status: 'paid',
    holders: [],
  });
});
