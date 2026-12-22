import { expect, onTestFinished, test } from 'bun:test';
import { entryChangeReaders, runActionProposalAnswer } from '@heynixie/api';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import type { ActionAttempt } from '@heynixie/connectors/connector';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { RuleEntry } from '@heynixie/policy/rules';
import { buildRuleEntry, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import type { Prepared, ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import { buildToolRegistry, findToolDeclaration } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildStubActionQueue, testToolTextValues } from '@heynixie/tools/test-utils';
import type { ComputerReply } from '@heynixie/wire/computer';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import {
  seedCardEntry,
  seedLockKey,
  seedSealedEntry,
  startTestComputer,
  startTestVault,
} from '../test-utils';
import { buildAccountTools } from './build-account-tools';
import { probeVaultEntryChanged } from './probe-vault-entry-changed';

type Context = Awaited<ReturnType<typeof setupTest>>;

async function setupTest() {
  const password = 'Zk3-plain-password-77';

  const api = await startTestVault();

  const added = await writeEntryAdd(api.vault.context, {
    label: 'library card',
    origins: ['https://library.example.org'],
    username: 'nix@example.net',
    password,
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const signedIn: ComputerReply = {
    kind: 'filled',
    ok: true,
    origin: 'https://library.example.org',
    page: {
      url: 'https://library.example.org/account',
      status: 200,
      title: 'Account',
      text: 'Signed in as a member',
      links: [],
    },
    filled: ['username', 'password'],
    isNavigated: true,
    hasPasswordField: false,
    hasCardField: false,
    pageTotal: null,
    bankCheck: 'none' as const,
    report: null,
  };

  const guest = await startTestComputer(
    { writer: api.writer },
    {
      origin: 'https://library.example.org',
      url: 'https://library.example.org/login',
      fillReply: signedIn,
    },
  );

  const accounts = buildAccountTools({
    service: api.vault,
    computer: guest.options,
    ownerName: 'Sam',
    isMailOn: false,
  });

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: accounts.tools.map((tool) => tool.name),
    model: { model: 'm', profile: 'p' },
  };

  const findTool = (name: string): ToolDefinition => {
    const found = accounts.tools.find((tool) => tool.name === name);

    invariant(found, `the tool ${name} exists`);

    return found;
  };

  const signInInput = { tab: guest.tab, account: added.account, submit: 'E3' };

  // prepares the call as the endpoint does, and queues nothing
  const prepare = async (name: string, input: JSONObject) => {
    const prepared = await findTool(name).prepare?.(input, { run });

    invariant(prepared, `the tool ${name} has a prepare step`);

    return prepared;
  };

  const prepareReady = async (name: string, input: JSONObject): Promise<Prepared> => {
    const prepared = await prepare(name, input);

    invariant('destinations' in prepared, `the call to ${name} was prepared`);

    return prepared;
  };

  // runs the approved call as the action queue does, under the hash the endpoint would give it
  const runApproved = (name: string, input: JSONObject, prepared: Prepared) => {
    const attempt: ActionAttempt = {
      actionID: 'action-1',
      tool: name,
      arguments: input,
      snapshotHash: 'sha256:test',
      attempt: 1,
      idempotencyKey: 'key-1',
      destinations: [...prepared.destinations],
      actionHash: buildActionHash({
        tool: name,
        input,
        destinations: [...prepared.destinations],
        deadlineAt: null,
        expectURL: prepared.expectURL,
        expectWindow: prepared.expectWindow,
      }),
      deadlineAt: null,
    };

    return accounts.connector.run(attempt);
  };

  // calls the tool as the model does, through the registry and the decision point, so a call that
  // is not refused first writes its card
  const registry = buildToolRegistry(accounts.tools, testToolTextValues);
  const queue = buildStubActionQueue();

  // the owner's rules beside the starter rules, which a test adds to before it calls a tool
  const ownerRules: RuleEntry[] = [];

  const callTool = (name: string, input: JSONObject) =>
    runToolCall({ tool: name, input, toolUseID: null }, run, {
      registry,
      decide: readStarterDecisionPoint((tool) => findToolDeclaration(registry, tool), {
        extraRules: [...ownerRules],
      }),
      log: api.context.log,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      queue: queue.queue,
      queuedWaitMs: 10_000,
    });

  const readCardKinds = async () => {
    const written = await readRecords(api.context.log, { afterSequence: 0 });

    return written
      .map((entry) => entry.record.kind)
      .filter((kind) => kind === 'policy.action_proposed');
  };

  const answerCard = async () => {
    const written = await readRecords(api.context.log, { afterSequence: 0 });

    const card = written.find((entry) => entry.record.kind === 'policy.action_proposed');

    invariant(card, 'a card was written');

    const shortID = card.record.payload['shortID'];

    invariant(typeof shortID === 'string', 'the card has a short ID');

    entryChangeReaders.set([probeVaultEntryChanged]);

    onTestFinished(() => {
      entryChangeReaders.set([]);
    });

    return runActionProposalAnswer(api.context, {
      answer: 'approve',
      proposalID: shortID,
    });
  };

  const readFills = () => guest.state.requests.filter((request) => request.op === 'fill');

  return {
    api,
    account: added.account,
    accounts,
    guest,
    signedIn,
    signInInput,
    password,
    prepare,
    prepareReady,
    runApproved,
    readFills,
    findTool,
    callTool,
    readCardKinds,
    answerCard,
    queue,

    // the owner's rule that asks before each sign-in, so a sign-in waits on a card
    askBeforeSignIns: () => {
      ownerRules.push(buildRuleEntry('ask-sign-ins', { outcome: 'ask', effects: ['sign_in'] }));
    },
    lockEntry: async () => {
      const laptop = await createDeviceSession(api.context, 'laptop');
      const passkey = await seedPasskey(api.context, { caller: laptop.caller });

      await seedLockKey(api.vault.context, passkey.authenticator.credentialID);
      await seedSealedEntry(api.vault.context, added.account);
    },
  };
}

test('it prepares a sign-in with the tab’s own origin, the entry’s group and its version in the hashed window', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepare('account.sign_in', ctx.signInInput);
  const group = await ctx.api.vault.readEntryFacts(ctx.account);

  expect(prepared).toStrictEqual({
    destinations: ['library.example.org'],
    entryGroup: group?.groupShortID ?? '',
    expectURL: 'https://library.example.org/login',
    expectWindow: {
      account: ctx.account,
      origin: 'https://library.example.org',
      entryVersion: 1,
    },
  });
});

test('it fills the username and the password and returns signed_in with the page after', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);
  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect([response, ctx.readFills()]).toStrictEqual([
    {
      kind: 'success',
      result: {
        status: 'signed_in',
        tab: ctx.guest.tab,
        url: 'https://library.example.org/account',
        fields: ['username', 'password'],
        part: 1,
        parts: 1,
        text: 'Signed in as a member',
      },
    },
    [
      {
        op: 'fill',
        tab: 'g1',
        expectOrigin: 'https://library.example.org',
        expectURL: 'https://library.example.org/login',
        fields: [
          { role: 'username', value: 'nix@example.net' },
          { role: 'password', value: ctx.password },
        ],
        submit: { element: 'E3', expectTotal: null },
      },
    ],
  ]);
});

test('it dots out the password a page echoes in the text of its page after', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  ctx.guest.state.fillReply = {
    ...ctx.signedIn,
    page: { ...ctx.signedIn.page, text: `You typed ${ctx.password} just now` },
  };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(JSON.stringify(response)).not.toContain(ctx.password);
});

test('it dots out the password a page echoes after the vault password changed during the sign-in', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  ctx.guest.state.answerFill = async () => {
    await ctx.api.vault.updateEntry({
      account: ctx.signInInput.account,
      group: undefined,
      password: 'Edited-by-the-user-5521',
      guard: () => Promise.resolve(true),
    });

    return {
      ...ctx.signedIn,
      page: { ...ctx.signedIn.page, text: `You typed ${ctx.password} just now` },
    };
  };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(JSON.stringify(response)).not.toContain(ctx.password);
});

test('it hands the recorder the password with a marker that names the account', async () => {
  const ctx = await setupTest();
  const values = await ctx.api.vault.guard.readGuardedValues();

  expect(values).toStrictEqual([
    { value: ctx.password, kind: 'text', marker: `[vault password removed: ${ctx.account}]` },
  ]);
});

test.each([
  { title: 'a page that moved on', isNavigated: false, hasPasswordField: false, status: 'filled' },
  { title: 'a second step', isNavigated: true, hasPasswordField: true, status: 'next_step' },
  { title: 'a signed-in page', isNavigated: true, hasPasswordField: false, status: 'signed_in' },
] as const)('it returns $status for $title', async (row) => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  ctx.guest.state.fillReply = {
    ...ctx.signedIn,
    isNavigated: row.isNavigated,
    hasPasswordField: row.hasPasswordField,
  };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(response).toMatchObject({ kind: 'success', result: { status: row.status } });
});

test('it tells the assistant to ask the owner when a sign-in leaves the page as it was', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  ctx.guest.state.fillReply = { ...ctx.signedIn, isNavigated: false };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(response).toMatchObject({
    result: { status: 'filled', message: expect.stringContaining('Ask Sam to fix the password') },
  });
});

test('it tells the assistant to reset an account of its own through its mailbox', async () => {
  const ctx = await setupTest();

  const added = await ctx.api.vault.addEntry({
    label: 'forum login',
    origins: ['https://library.example.org'],
    username: 'nix@example.net',
    password: 'Other-password-55',
    group: undefined,
    isAssistantOwned: true,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const accounts = buildAccountTools({
    service: ctx.api.vault,
    computer: ctx.guest.options,
    ownerName: 'Sam',
    isMailOn: true,
  });

  const input = { ...ctx.signInInput, account: added.account };
  const signIn = accounts.tools.find((tool) => tool.name === 'account.sign_in');

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: ['account.sign_in'],
    model: { model: 'm', profile: 'p' },
  };

  const prepared = await signIn?.prepare?.(input, { run });

  invariant(prepared && 'destinations' in prepared, 'the call was prepared');

  ctx.guest.state.fillReply = { ...ctx.signedIn, isNavigated: false };

  const response = await accounts.connector.run({
    actionID: 'action-2',
    tool: 'account.sign_in',
    arguments: input,
    snapshotHash: 'sha256:test',
    attempt: 1,
    idempotencyKey: 'key-2',
    destinations: [...prepared.destinations],
    actionHash: buildActionHash({
      tool: 'account.sign_in',
      input,
      destinations: [...prepared.destinations],
      deadlineAt: null,
      expectURL: prepared.expectURL,
      expectWindow: prepared.expectWindow,
    }),
    deadlineAt: null,
  });

  expect(response).toMatchObject({
    result: { message: expect.stringContaining('mail.wake_set') },
  });
});

test.each([
  { reason: 'origin_mismatch', code: 'ORIGIN_MISMATCH' },
  { reason: 'no_field', code: 'NO_FIELD' },
  { reason: 'cross_origin_submit', code: 'CROSS_ORIGIN_SUBMIT' },
  { reason: 'tab_gone', code: 'TAB_GONE' },
  { reason: 'stale_element', code: 'STALE_ELEMENT' },
  { reason: 'page_changed', code: 'PAGE_CHANGED' },
  { reason: 'failed', code: 'FAILED' },
] as const)('it refuses the action with $code when the guest refuses with $reason', async (row) => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  ctx.guest.state.fillReply = {
    kind: 'fill-refused',
    ok: false,
    reason: row.reason,
    origin: 'https://library.example.org',
    hasFilled: false,
    stoppedAt: 'checks',
    report: null,
  };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(response).toMatchObject({
    kind: 'refused',
    reason: expect.stringMatching(new RegExp(`^${row.code}: `, 'u')),
  });

  expect(ctx.readFills()).toHaveLength(1);
});

test.each([
  {
    reason: 'origin_mismatch',
    hasFilled: false,
    stoppedAt: 'checks',
    says: 'so nothing was filled',
  },
  { reason: 'page_changed', hasFilled: false, stoppedAt: 'checks', says: 'so nothing was filled' },
  { reason: 'stale_element', hasFilled: false, stoppedAt: 'checks', says: 'so nothing was filled' },
  {
    reason: 'origin_mismatch',
    hasFilled: true,
    stoppedAt: 'typing',
    says: 'so the fill stopped before the submit',
  },
  {
    reason: 'page_changed',
    hasFilled: true,
    stoppedAt: 'typing',
    says: 'so the fill stopped before the submit',
  },
  {
    reason: 'stale_element',
    hasFilled: true,
    stoppedAt: 'typing',
    says: 'so the fill stopped before the submit',
  },
] as const)(
  'it says "$says" when the guest refuses with $reason and hasFilled $hasFilled',
  async (row) => {
    const ctx = await setupTest();
    const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

    ctx.guest.state.fillReply = {
      kind: 'fill-refused',
      ok: false,
      reason: row.reason,
      origin: 'https://library.example.org',
      hasFilled: row.hasFilled,
      stoppedAt: row.stoppedAt,
      report: null,
    };

    const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

    expect(response).toMatchObject({ kind: 'refused', reason: expect.stringContaining(row.says) });
  },
);

test('it keeps the fill report in the reason of a refusal', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  const report = {
    url: 'https://library.example.org/login',
    frames: [{ origin: 'https://library.example.org', isAllowed: true }],
    fields: [],
    error: null,
  };

  ctx.guest.state.fillReply = {
    kind: 'fill-refused',
    ok: false,
    reason: 'no_field',
    origin: 'https://library.example.org',
    hasFilled: false,
    stoppedAt: 'checks',
    report,
  };

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason: expect.stringContaining(`. Report: ${JSON.stringify(report)}`),
  });
});

test('it keeps what the call expects of the page when the computer is busy, so the retry fills', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  const hold = Promise.withResolvers<void>();

  ctx.guest.state.holdFill = hold.promise;

  const occupied = ctx.guest.options.computer.call({
    request: {
      op: 'fill',
      tab: 'g1',
      expectOrigin: 'https://library.example.org',
      expectURL: 'https://library.example.org/login',
      fields: [{ role: 'password', value: 'unrelated' }],
      submit: { element: 'E1', expectTotal: null },
    },
    timeoutMs: 10_000,
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
  });

  await waitFor(() => ctx.readFills().length === 1);

  const busy = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  hold.resolve();

  await occupied;

  ctx.guest.state.holdFill = null;

  const retried = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect([busy.kind, retried.kind]).toStrictEqual(['refused_retryable', 'success']);
});

test('it refuses with ENTRY_CHANGED before any fill when the entry changed after the approval', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  await ctx.api.vault.updateEntry({
    account: ctx.account,
    group: undefined,
    password: 'Another-password-99',
    guard: () => Promise.resolve(true),
  });

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect([response, ctx.readFills()]).toStrictEqual([
    { kind: 'refused', reason: expect.stringContaining('changed after it was approved') },
    [],
  ]);
});

test('it refuses with ENTRY_CHANGED before any fill when the entry was forgotten after the approval', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true));

  const response = await ctx.runApproved('account.sign_in', ctx.signInInput, prepared);

  expect([response, ctx.readFills()]).toStrictEqual([
    { kind: 'refused', reason: expect.stringContaining('changed after it was approved') },
    [],
  ]);
});

test.each([
  {
    title: 'an account no entry holds',
    code: 'UNKNOWN_ACCOUNT',
    arrangeInput: (ctx: Context) => Promise.resolve({ ...ctx.signInInput, account: 'nosuchacct' }),
  },
  {
    title: 'a tab whose origin is none of the entry’s',
    code: 'ORIGIN_MISMATCH',
    arrangeInput: (ctx: Context) => {
      ctx.guest.state.origin = 'https://login.library.example.org';
      ctx.guest.state.url = 'https://login.library.example.org/';

      return Promise.resolve(ctx.signInInput);
    },
  },
  {
    title: 'a tab that is gone',
    code: 'TAB_GONE',
    arrangeInput: (ctx: Context) => Promise.resolve({ ...ctx.signInInput, tab: 't9' }),
  },
  {
    title: 'a forgotten entry',
    code: 'ACCOUNT_FORGOTTEN',
    arrangeInput: async (ctx: Context) => {
      await ctx.api.vault.forgetEntry(ctx.account, () => Promise.resolve(true));

      return ctx.signInInput;
    },
  },
  {
    title: 'an account that is a card',
    code: 'WRONG_KIND',
    arrangeInput: async (ctx: Context) => ({
      ...ctx.signInInput,
      account: await seedCardEntry(ctx.api.vault.context),
    }),
  },
] as const)(
  'it refuses $title with $code from the prepare step, and writes no card',
  async (row) => {
    const ctx = await setupTest();
    const input = await row.arrangeInput(ctx);
    const result = await ctx.callTool('account.sign_in', input);
    const cards = await ctx.readCardKinds();

    expect([result.structuredContent, cards, ctx.queue.actions]).toStrictEqual([
      { refused: expect.objectContaining({ code: row.code }) },
      [],
      [],
    ]);
  },
);

test('it writes one card for a sign-in that an ask rule of the owner catches', async () => {
  const ctx = await setupTest();

  ctx.askBeforeSignIns();

  await ctx.callTool('account.sign_in', ctx.signInInput);

  const cards = await ctx.readCardKinds();

  expect(cards).toStrictEqual(['policy.action_proposed']);
});

test('it refuses the approval of a sign-in card as a conflict when the entry changed after the card opened', async () => {
  const ctx = await setupTest();

  ctx.askBeforeSignIns();

  await ctx.callTool('account.sign_in', ctx.signInInput);

  await ctx.api.vault.updateEntry({
    account: ctx.account,
    group: undefined,
    password: 'Another-password-99',
    guard: () => Promise.resolve(true),
  });

  const answer = await ctx.answerCard();

  expect(answer).toStrictEqual({
    status: 'refused',
    code: 'CONFLICT',
    reason: 'the proposal changed since its card showed it',
  });
});

test('it lists an account whose password is shorter than the minimum with a warning', async () => {
  const ctx = await setupTest();

  const added = await writeEntryAdd(ctx.api.vault.context, {
    label: 'garden shed',
    origins: ['https://shed.example.org'],
    username: null,
    password: 'e',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added', 'the entry is added');

  const listed = await ctx.findTool('account.list').run(
    { callID: 'c', tool: 'account.list', input: {}, toolUseID: null },
    {
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'm', profile: 'p' },
      },
      callSequence: 1,
    },
  );

  expect(added.isGuarded).toBeFalse();

  expect(listed).toMatchObject({
    status: 'ok',
    result: {
      accounts: expect.arrayContaining([
        expect.objectContaining({
          account: added.account,
          warning: "its password is shorter than 8 characters, so nixie can't redact it",
        }),
      ]),
    },
  });
});

test('it lists the accounts with no password and leaves a forgotten one out', async () => {
  const ctx = await setupTest();

  const listed = await ctx.findTool('account.list').run(
    { callID: 'c', tool: 'account.list', input: {}, toolUseID: null },
    {
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'm', profile: 'p' },
      },
      callSequence: 1,
    },
  );

  expect(JSON.stringify(listed)).not.toContain(ctx.password);

  expect(listed).toMatchObject({
    status: 'ok',
    result: {
      accounts: [
        {
          account: ctx.account,
          label: 'library card',
          origins: ['https://library.example.org'],
          username: 'nix@example.net',
          state: 'ready',
        },
      ],
    },
  });
});

test('it adds the origin the tab shows to the entry when it is approved', async () => {
  const ctx = await setupTest();

  ctx.guest.state.origin = 'https://login.library.example.org';
  ctx.guest.state.url = 'https://login.library.example.org/';

  const input = { tab: ctx.guest.tab, account: ctx.account };

  const prepared = await ctx.prepareReady('account.add_origin', input);
  const response = await ctx.runApproved('account.add_origin', input, prepared);
  const facts = await ctx.api.vault.readEntryFacts(ctx.account);

  expect([response, facts?.origins, facts?.version]).toStrictEqual([
    {
      kind: 'success',
      result: {
        account: ctx.account,
        origins: ['https://library.example.org', 'https://login.library.example.org'],
      },
    },
    ['https://library.example.org', 'https://login.library.example.org'],
    2,
  ]);
});

test('it refuses add_origin for an origin the entry holds already', async () => {
  const ctx = await setupTest();

  const prepared = await ctx.prepare('account.add_origin', {
    tab: ctx.guest.tab,
    account: ctx.account,
  });

  expect(prepared).toMatchObject({ refusalCode: 'ORIGIN_KNOWN' });
});

test('it adds no origin when the entry changed after the approval', async () => {
  const ctx = await setupTest();

  ctx.guest.state.origin = 'https://login.library.example.org';
  ctx.guest.state.url = 'https://login.library.example.org/';

  const input = { tab: ctx.guest.tab, account: ctx.account };

  const prepared = await ctx.prepareReady('account.add_origin', input);

  await ctx.api.vault.updateEntry({
    account: ctx.account,
    group: undefined,
    password: 'Another-password-99',
    guard: () => Promise.resolve(true),
  });

  const response = await ctx.runApproved('account.add_origin', input, prepared);
  const facts = await ctx.api.vault.readEntryFacts(ctx.account);

  expect([response, facts?.origins]).toStrictEqual([
    { kind: 'refused', reason: expect.stringContaining('changed after it was approved') },
    ['https://library.example.org'],
  ]);
});

test('it declares the sign-in tools queued, and add_origin with the effect that always asks', async () => {
  const ctx = await setupTest();

  const declared = ctx.accounts.tools.map((tool) => [
    tool.name,
    tool.execution,
    tool.declaration.effects,
  ]);

  expect(declared).toStrictEqual([
    ['account.list', 'direct', ['read']],
    ['account.inspect', 'direct', ['read']],
    ['account.sign_in', 'queued', ['sign_in']],
    ['account.sign_up', 'queued', ['account_create']],
    ['account.rotate', 'queued', ['sign_in']],
    ['account.add_origin', 'queued', ['account_origin']],
  ]);
});

test('it hands the guest an inspect request and returns its report', async () => {
  const ctx = await setupTest();

  ctx.guest.state.fillReply = {
    kind: 'inspected',
    dump: null,
    ok: true,
    report: { url: 'https://library.example.org/login', frames: [], fields: [], error: null },
  };

  const result = await ctx.findTool('account.inspect').run(
    { callID: 'c', tool: 'account.inspect', input: { tab: ctx.guest.tab }, toolUseID: null },
    {
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'm', profile: 'p' },
      },
      callSequence: 1,
    },
  );

  expect(result).toStrictEqual({
    status: 'ok',
    result: {
      report: { url: 'https://library.example.org/login', frames: [], fields: [], error: null },
    },
  });
});

test('it asks the guest for a card look when the inspect names the kind card', async () => {
  const ctx = await setupTest();

  ctx.guest.state.inspectReply = {
    kind: 'inspected',
    dump: null,
    ok: true,
    report: { url: 'https://library.example.org/pay', frames: [], fields: [], error: null },
  };

  await ctx.findTool('account.inspect').run(
    {
      callID: 'c',
      tool: 'account.inspect',
      input: { tab: ctx.guest.tab, kind: 'card' },
      toolUseID: null,
    },
    {
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'm', profile: 'p' },
      },
      callSequence: 1,
    },
  );

  const sent = ctx.guest.state.requests.findLast((request) => request.op === 'inspect');

  expect(sent).toStrictEqual({
    op: 'inspect',
    tab: 'g1',
    kind: 'card',
    isDump: false,
  });
});

test('it asks for a card on a locked entry and fills nothing before the tap', async () => {
  const ctx = await setupTest();

  await ctx.lockEntry();

  const result = await ctx.callTool('account.sign_in', ctx.signInInput);

  expect({
    result: JSON.stringify(result),
    cards: await ctx.readCardKinds(),
    fills: ctx.readFills(),
  }).toStrictEqual({
    result: expect.any(String),
    cards: [expect.any(String)],
    fills: [],
  });
});

test('it marks a sign-in on a locked entry as always asked', async () => {
  const ctx = await setupTest();

  await ctx.lockEntry();

  const prepared = await ctx.prepareReady('account.sign_in', ctx.signInInput);

  expect(prepared.alwaysAsk).toBe(true);
});

test('it hands no secret of a locked entry to a fill', async () => {
  const ctx = await setupTest();

  await ctx.lockEntry();

  const handed: string[] = [];

  const filled = await ctx.api.vault.fillEntry(
    { account: ctx.account, expectedVersion: 2 },
    (secret) => {
      handed.push(secret);
    },
  );

  expect({ kind: filled.kind, handed }).toStrictEqual({ kind: 'locked', handed: [] });
});

test('it lists a locked account with its label, a note that nixie cannot read its length, and no secret', async () => {
  const ctx = await setupTest();

  await ctx.lockEntry();

  const listed = await ctx.findTool('account.list').run(
    { callID: 'c', tool: 'account.list', input: {}, toolUseID: null },
    {
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'm', profile: 'p' },
      },
      callSequence: 1,
    },
  );

  expect({ listed, hasSecret: JSON.stringify(listed).includes(ctx.password) }).toStrictEqual({
    listed: {
      status: 'ok',
      result: {
        accounts: [
          {
            account: ctx.account,
            kind: 'password',
            label: 'library card',
            group: 'household',
            isLocked: true,
            origins: ['https://library.example.org'],
            username: 'nix@example.net',
            state: 'ready',
            warning:
              "it is locked, so nixie can't read its length; nixie can't redact a password " +
              'shorter than 8 characters',
          },
        ],
      },
    },
    hasSecret: false,
  });
});

test('it refuses the approval of a sign-in card as a conflict when the entry was locked after the card opened', async () => {
  const ctx = await setupTest();

  ctx.askBeforeSignIns();

  await ctx.callTool('account.sign_in', ctx.signInInput);
  await ctx.lockEntry();

  const answer = await ctx.answerCard();
  const records = await readRecords(ctx.api.context.log, { afterSequence: 0 });

  expect({
    answer,
    fills: ctx.readFills(),
    hasSecret: JSON.stringify([answer, records]).includes(ctx.password),
  }).toStrictEqual({
    answer: {
      status: 'refused',
      code: 'CONFLICT',
      reason: 'the proposal changed since its card showed it',
    },
    fills: [],
    hasSecret: false,
  });
});
