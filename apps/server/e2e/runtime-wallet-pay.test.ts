import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import {
  createTestClient,
  makeHasTool,
  runHostCommand,
  startE2ENixie,
} from '@heynixie/server/test-utils';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readModelRequest } from '../src/test-utils/read-model-request';

async function setupTest() {
  const origin = 'https://nixie.example.org';

  // The scan includes checkout URLs, so a five-digit test code can match a random port.
  const card = { number: '4929111122223333', expiry: '12/31', code: '58173608291437' };

  // the form body of each payment that the checkout took
  const taken: string[] = [];
  const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };

  const page = (total: string, script = '') =>
    new Response(
      `<h1>Checkout</h1><p id="t">Order total: ${total}</p>${script}<form method="post" action="/pay"><input name="n" autocomplete="cc-number"><input name="e" autocomplete="cc-exp"><input name="c" autocomplete="cc-csc"><button type="submit">Pay</button></form>`,
      html,
    );

  // the card fill refuses a page that is not HTTPS, so the checkout serves a certificate of its own
  const certificateFolder = await mkdtemp(join(tmpdir(), 'wallet-pay-'));

  const key = join(certificateFolder, 'key.pem');
  const certificate = join(certificateFolder, 'cert.pem');

  const generated = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${key} -out ${certificate} -days 1 -subj /CN=pages.test`.split(
      ' ',
    ),
    { stdout: 'ignore', stderr: 'ignore' },
  );

  expect(generated.exitCode).toBe(0);

  onTestFinished(() => rm(certificateFolder, { recursive: true, force: true }));

  const site = Bun.serve({
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(certificate) },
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

  const added = await client.vault.add({
    kind: 'card' as const,
    label: 'garden club card',
    secret: card,
  });

  const account = added.account;

  // the PRF output that the stand-in passkey returns
  const prfOutput = crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' });
  const prf = { credentialID: authenticator.credentialID, output: prfOutput };
  const siteURL = `https://pages.test:${String(site.port)}/`;
  const isTurn = makeHasTool('mcp__nixie__wallet_pay');

  // Writes a rule that allows a purchase on the test checkout, and starts nixie again, because the
  // definitions seed when nixie starts
  const restartWithRule = async (outcome: 'allow' | 'ask') => {
    await first.kill();

    await mkdir(join(nixie.directory, 'definitions', 'rules'), { recursive: true });

    await writeFile(
      join(nixie.directory, 'definitions', 'rules', 'card-purchases.yaml'),
      [
        `${outcome}-card-purchases:`,
        `  outcome: ${outcome}`,
        '  tools:',
        '    - wallet.pay',
        '  destinations:',
        '    - pages.test*',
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

  // The starter rules allow a purchase, so a test that wants the user asked writes a rule that asks
  const allow = () => restartWithRule('allow');
  const ask = () => restartWithRule('ask');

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
    allow,
    ask,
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
  };
}

test('it pays with no ask when a rule allows it, and no part of the card reaches a result, record, log or file', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.allow();

  ctx.pay('checkout');

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const result = await ctx.readPayResult();
  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');
  const holders = await ctx.readCardPlaces(allowed.process);
  const asked = await allowed.client.approvals.listItems();

  await allowed.process.kill();

  expect({
    status: outcome.payload['status'],
    result,
    allowedBy: recorded.payload['allowedBy'],
    posted: ctx.taken,
    asked: asked.items,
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
    allowedBy: { kind: 'rule', rule: 'allow-card-purchases', revision: expect.any(Number) },
    posted: [`n=${ctx.card.number}&e=${encodeURIComponent(ctx.card.expiry)}&c=${ctx.card.code}`],
    asked: [],
    holders: [],
  });
});

test('it refuses TOTAL_MISMATCH, with the total the page shows, when the page total differs from the declared amount', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.allow();

  ctx.pay('dearer');

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  // the refusal comes back to the model as the result of its call, before any action is queued;
  // the messages hold it, and the tool's description names the code too
  const refusal = await waitFor(
    () => {
      const found = ctx.nixie.model.requests
        .map((request) => JSON.stringify(request.body?.messages))
        .find((body) => body.includes('TOTAL_MISMATCH'));

      expect(found).toBeDefined();

      return found ?? '';
    },
    { timeoutMs: 10_000 },
  );

  const asked = await allowed.client.approvals.listItems();

  await allowed.process.kill();

  expect({
    showsPageTotal: refusal.includes('9.00 USD'),
    asked: asked.items,
    posted: ctx.taken,
  }).toStrictEqual({ showsPageTotal: true, asked: [], posted: [] });
});

test('it asks, though a rule allows the purchase, when the page shows no total, and pays once approved', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.allow();

  ctx.pay('bare');

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const item = await waitFor(
    async () => {
      const items = await allowed.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  await allowed.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: await allowed.sign({
      kind: 'answer',
      proposalID: proposal.proposalID,
      actionHash: proposal.actionHash,
      choice: 'approve',
    }),
  });

  const result = await ctx.readPayResult();
  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');

  await allowed.process.kill();

  expect({
    status: result?.['status'],
    pageTotal: result?.['pageTotal'],
    recorded: recorded.payload['pageTotalMicros'],
    allowedBy: recorded.payload['allowedBy'],
    posted: ctx.taken.length,
  }).toStrictEqual({
    status: 'paid',
    pageTotal: undefined,
    recorded: null,
    allowedBy: { kind: 'approval', approval: expect.any(String) },
    posted: 1,
  });
});

test('it ends as an unconfirmed purchase, with nothing submitted, when the total moves after the card is typed', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.allow();

  ctx.pay('changing');

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');
  const holders = await ctx.readCardPlaces(allowed.process);

  await allowed.process.kill();

  expect({
    status: outcome.payload['status'],
    recorded: recorded.payload['status'],
    posted: ctx.taken,
    holders,
  }).toStrictEqual({ status: 'done', recorded: 'unconfirmed', posted: [], holders: [] });
});

test('it asks for a passkey and pays on one approval of a purchase that a rule asks about', async () => {
  const ctx = await setupTest();
  const asked = await ctx.ask();

  ctx.pay('checkout');

  ignoreRejection(
    asked.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const item = await waitFor(
    async () => {
      const items = await asked.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  await asked.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    passkey: await asked.sign({
      kind: 'answer',
      proposalID: proposal.proposalID,
      actionHash: proposal.actionHash,
      choice: 'approve',
    }),
  });

  const result = await ctx.readPayResult();
  const recorded = await ctx.nixie.waitForRecord((record) => record.kind === 'purchase.recorded');
  const holders = await ctx.readCardPlaces(asked.process);

  await asked.process.kill();

  expect({
    isFreshTap: item?.isFreshTap,
    status: result?.['status'],
    allowedBy: recorded.payload['allowedBy'],
    holders,
  }).toStrictEqual({
    isFreshTap: false,
    status: 'paid',
    allowedBy: { kind: 'approval', approval: expect.any(String) },
    holders: [],
  });
});

test('it leaves a purchase that repeats to the rules, as it does a one-off purchase', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.allow();

  ctx.pay('checkout', { repeats: 'monthly' });

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Subscribe to the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const result = await ctx.readPayResult();

  const recorded = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'purchase.recorded' && record.payload['repeats'] === 'monthly',
  );

  const asked = await allowed.client.approvals.listItems();

  await allowed.process.kill();

  expect({
    status: result?.['status'],
    repeats: recorded.payload['repeats'],
    asked: asked.items,
  }).toStrictEqual({ status: 'paid', repeats: 'monthly', asked: [] });
});

test('it asks for a fresh tap on a locked card, refuses a batch answer, and pays on the tap', async () => {
  const ctx = await setupTest();
  const locked = await ctx.lock();
  const allowed = await ctx.allow();

  ctx.pay('checkout');

  ignoreRejection(
    allowed.process.request('sendMessage', {
      thread: 'conversation',
      text: 'Buy the font licence with the club card.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const item = await waitFor(
    async () => {
      const items = await allowed.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items[0];
    },
    { timeoutMs: 10_000 },
  );

  const proposal = item?.proposal;

  if (proposal === undefined) {
    throw new Error('no card waits');
  }

  const batch = await allowed.client.approvals.answerProposals({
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

  const tap = await locked.open(allowed.client, {
    kind: 'locked_answer',
    op: 'answer',
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
  });

  await allowed.client.approvals.answerProposal({
    proposalID: proposal.proposalID,
    actionHash: proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
    ...tap,
  });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'wallet.pay',
  );

  const result = await ctx.readPayResult();
  const holders = await ctx.readCardPlaces(allowed.process, [tap.entryKey]);

  await allowed.process.kill();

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
