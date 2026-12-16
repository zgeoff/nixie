import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import type { ComputerReply, FillReport } from '@heynixie/wire/computer';
import invariant from 'tiny-invariant';
import { removeFillDump } from '../dump/remove-fill-dump';
import { getTestDumpFolder, startTestAccountTools } from '../test-utils';

async function setupTest() {
  const tools = await startTestAccountTools();

  const readSignedUpAccount = (response: Awaited<ReturnType<typeof tools.runCall>>) => {
    invariant(response.kind === 'success', 'the sign-up ran');

    const account = response.result['account'];

    invariant(typeof account === 'string', 'the result names the account');

    return account;
  };

  const refuseSignUp = () => {
    tools.guest.state.fillReply = {
      kind: 'fill-refused',
      ok: false,
      reason: 'no_field',
      origin: 'https://library.example.org',
      hasFilled: false,
      stoppedAt: 'checks',
      report: null,
    };
  };

  const stay = () => {
    tools.guest.state.fillReply = { ...tools.signedIn, isNavigated: false };
  };

  return { ...tools, readSignedUpAccount, refuseSignUp, stay };
}

test('it prepares a sign-up with the default group and the tab’s own origin in the hashed window', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepare('account.sign_up', ctx.signUpInput);
  const groups = await ctx.api.vault.readGroups();

  expect(prepared).toStrictEqual({
    destinations: ['library.example.org'],
    entryGroup: groups[0]?.shortID ?? '',
    expectURL: 'https://library.example.org/join',
    expectWindow: {
      account: '',
      origin: 'https://library.example.org',
      entryVersion: 0,
      group: groups[0]?.shortID ?? '',
    },
  });
});

test('it fills the username and the new-password fields with one made password and leaves a ready entry', async () => {
  const ctx = await setupTest();
  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const password = await ctx.readSecret(account);
  const facts = await ctx.api.vault.readEntryFacts(account);

  expect([response, ctx.readFill().fields, facts]).toStrictEqual([
    {
      kind: 'success',
      result: {
        status: 'signed_in',
        account,
        state: 'ready',
        tab: ctx.guest.tab,
        url: 'https://library.example.org/welcome',
        fields: ['username', 'new_password'],
        part: 1,
        parts: 1,
        text: 'Welcome, new member',
      },
    },
    [
      { role: 'username', value: 'nix@example.net' },
      { role: 'new_password', value: password },
    ],
    expect.objectContaining({
      state: 'ready',
      origins: ['https://library.example.org'],
      isAssistantOwned: true,
      username: 'nix@example.net',
    }),
  ]);
});

test('it keeps the made password out of the result and out of every record', async () => {
  const ctx = await setupTest();
  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const password = await ctx.readSecret(account);
  const records = await ctx.readEveryRecord();

  expect([JSON.stringify(response).includes(password), records.includes(password)]).toStrictEqual([
    false,
    false,
  ]);
});

test('it dots out the made password that a page echoes in its text', async () => {
  const ctx = await setupTest();

  ctx.guest.state.answerFill = (request) => ({
    ...ctx.signedIn,
    page: {
      ...ctx.signedIn.page,
      text: `Your password is ${request.fields.find((field) => field.role === 'new_password')?.value ?? ''}`,
    },
  });

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const sent = ctx.readFill().fields.find((field) => field.role === 'new_password')?.value ?? '';

  expect([sent.length, JSON.stringify(response).includes(sent)]).toStrictEqual([24, false]);
});

test('it makes a password of at most the stated length with no symbol when the rules say so', async () => {
  const ctx = await setupTest();

  const input = { ...ctx.signUpInput, passwordRules: { maxLength: 12, symbols: false } };

  await ctx.runCall('account.sign_up', input);

  expect(ctx.readFill().fields.at(-1)?.value).toMatch(/^[A-Za-z0-9]{12}$/u);
});

test('it removes the entry when the guest refuses the sign-up', async () => {
  const ctx = await setupTest();

  ctx.refuseSignUp();

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);
  const entries = await ctx.api.vault.readEntries();

  expect([response, entries.map((entry) => entry.state)]).toStrictEqual([
    { kind: 'refused', reason: expect.stringMatching(/^NO_FIELD: /u) },
    ['forgotten'],
  ]);
});

test.each<{ title: string; reply: ComputerReply }>([
  {
    title: 'a browser that failed',
    reply: { kind: 'failed', ok: false, reason: 'failed', message: 'the page crashed' },
  },
  {
    title: 'a guest that refused with failed after it began',
    reply: {
      kind: 'fill-refused',
      ok: false,
      reason: 'failed',
      origin: 'https://library.example.org',
      hasFilled: true,
      stoppedAt: 'typing',
      report: null,
    },
  },
  {
    title: 'a guest whose submit control went once the password was filled',
    reply: {
      kind: 'fill-refused',
      ok: false,
      reason: 'stale_element',
      origin: 'https://library.example.org',
      hasFilled: true,
      stoppedAt: 'typing',
      report: null,
    },
  },
])('it keeps the entry pending, and names it, after $title', async (row) => {
  const ctx = await setupTest();

  ctx.guest.state.fillReply = row.reply;

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);
  const entries = await ctx.api.vault.readEntries();

  const account = entries[0]?.account ?? '';

  expect([response.kind, entries.map((entry) => [entry.account, entry.state])]).toStrictEqual([
    'refused',
    [[account, 'pending']],
  ]);

  expect(response).toMatchObject({ reason: expect.stringContaining(`${account} stays pending`) });
});

test('it keeps the entry pending, and names it, when the guest stops answering after the fill began', async () => {
  const ctx = await setupTest();

  ctx.guest.state.answerFill = () => {
    throw new Error('the guest died');
  };

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);
  const entries = await ctx.api.vault.readEntries();

  const account = entries[0]?.account ?? '';

  expect([response.kind, entries.map((entry) => [entry.account, entry.state])]).toStrictEqual([
    'refused',
    [[account, 'pending']],
  ]);

  expect(response).toMatchObject({ reason: expect.stringContaining(`${account} stays pending`) });
});

test('it refuses a sign-up whose default group changed after the approval, and makes no entry', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepareReady('account.sign_up', ctx.signUpInput);

  await ctx.api.vault.addGroup({ name: 'club', guard: () => Promise.resolve(true) });
  await ctx.api.vault.setDefaultGroup({ name: 'club', guard: () => Promise.resolve(true) });

  const response = await ctx.runApproved('account.sign_up', ctx.signUpInput, prepared);
  const entries = await ctx.api.vault.readEntries();

  expect([response, entries]).toStrictEqual([
    { kind: 'refused', reason: expect.stringMatching(/^UNKNOWN_GROUP: .*changed after/u) },
    [],
  ]);
});

test('it keeps the site’s cookies when it removes the entry of a refused sign-up', async () => {
  const ctx = await setupTest();

  const cleared: (readonly string[])[] = [];

  ctx.api.vault.bindSiteClear((origins) => {
    cleared.push(origins);

    return Promise.resolve();
  });

  ctx.refuseSignUp();

  await ctx.runCall('account.sign_up', ctx.signUpInput);

  expect(cleared).toStrictEqual([]);
});

test('it clears the cookies and storage of each origin of an entry that is forgotten', async () => {
  const ctx = await setupTest();

  const cleared: (readonly string[])[] = [];

  ctx.api.vault.bindSiteClear((origins) => {
    cleared.push(origins);

    return Promise.resolve();
  });

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  await ctx.api.vault.forgetEntry(ctx.readSignedUpAccount(response), () => Promise.resolve(true));

  expect(cleared).toStrictEqual([['https://library.example.org']]);
});

test('it leaves a pending entry when the page stays, and the first sign-in that the site takes makes it ready', async () => {
  const ctx = await setupTest();

  ctx.stay();

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const pending = await ctx.api.vault.readEntryFacts(account);

  ctx.guest.state.fillReply = { ...ctx.signedIn, filled: ['username', 'password'] };

  await ctx.runCall('account.sign_in', { tab: ctx.guest.tab, account, submit: 'E3' });

  const ready = await ctx.api.vault.readEntryFacts(account);

  expect([response, pending?.state, ready?.state]).toStrictEqual([
    { kind: 'success', result: expect.objectContaining({ state: 'pending', status: 'filled' }) },
    'pending',
    'ready',
  ]);
});

test('it counts a pending entry with the waiting items once it waited past the notice time', async () => {
  const ctx = await setupTest();

  ctx.stay();

  await ctx.runCall('account.sign_up', ctx.signUpInput);

  const early = await ctx.api.vault.noticePending();

  ctx.clock.advance(ctx.api.vault.context.settings.pendingNoticeAfterMs + 1);

  const late = await ctx.api.vault.noticePending();
  const again = await ctx.api.vault.noticePending();
  const count = await ctx.api.vault.readUnsettledCount();

  expect([early, late, again, count]).toStrictEqual([0, 1, 0, 1]);
});

test('it never forgets a pending entry on its own', async () => {
  const ctx = await setupTest();

  ctx.stay();

  await ctx.runCall('account.sign_up', ctx.signUpInput);

  ctx.clock.advance(10 * ctx.api.vault.context.settings.pendingNoticeAfterMs);

  await ctx.api.vault.noticePending();

  const entries = await ctx.api.vault.readEntries();

  expect(entries.map((entry) => entry.state)).toStrictEqual(['pending']);
});

test.each([
  { title: 'a maxLength of 7', rules: { maxLength: 7 } },
  { title: 'a maxLength of 65', rules: { maxLength: 65 } },
])('it refuses BAD_RULES for $title, with no card', async (row) => {
  const ctx = await setupTest();

  const input = { ...ctx.signUpInput, passwordRules: row.rules };

  const prepared = await ctx.prepare('account.sign_up', input);

  expect(prepared).toMatchObject({ refusalCode: 'BAD_RULES' });
});

test('it refuses UNKNOWN_GROUP for a group no one named, with no card', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.prepare('account.sign_up', { ...ctx.signUpInput, group: 'nowhere' });

  expect(prepared).toMatchObject({ refusalCode: 'UNKNOWN_GROUP' });
});

test('it refuses the sign-up with NO_FIELD when the page holds no new-password field', async () => {
  const ctx = await setupTest();

  ctx.refuseSignUp();

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  expect(response).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/^NO_FIELD/u) });
});

test('it writes the fill record and a dump with no vault secret in it when a sign-up stays on the page', async () => {
  const ctx = await setupTest();

  const report: FillReport = {
    url: 'https://library.example.org/join?token=abc',
    frames: [{ origin: 'https://library.example.org', isAllowed: true }],
    fields: [
      {
        element: 'E1',
        tag: 'input',
        type: 'password',
        name: 'pw',
        id: null,
        autocomplete: 'new-password',
        label: 'Choose a password',
        frameOrigin: 'https://library.example.org',
        formAction: null,
        isVisible: true,
        role: 'new_password',
        skipped: null,
      },
    ],
    error: null,
  };

  // the guest leaks the password it was sent into its dump, as a bug in it could
  ctx.guest.state.answerFill = (request) => {
    const sent = request.fields.find((field) => field.role === 'new_password')?.value ?? '';

    ctx.guest.state.inspectReply = {
      kind: 'inspected',
      ok: true,
      report,
      dump: {
        files: [
          {
            name: 'frame-0.html',
            base64: Buffer.from(`<input value="${sent}">`).toString('base64'),
          },
        ],
      },
    };

    return { ...ctx.signedIn, isNavigated: false, report };
  };

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const password = await ctx.readSecret(account);

  const [failed] = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['account.fill_failed'],
    order: 'newest',
    limit: 1,
  });

  invariant(failed, 'a fill_failed record was written');

  const dumpName = `${String(failed.record.sequence)}.tar.zst`;
  const folder = getTestDumpFolder(ctx.api);

  const packed = await Bun.file(join(folder, dumpName)).bytes();

  const files = await new Bun.Archive(Bun.zstdDecompressSync(packed)).files();

  const html = await files.get('frame-0.html')?.text();

  expect([
    failed.record.payload['tool'],
    failed.record.payload['outcome'],
    JSON.stringify(failed.record.payload).includes('abc'),
    failed.record.erasable,
    html,
    html?.includes(password),
  ]).toStrictEqual([
    'account.sign_up',
    'filled',
    false,
    {
      status: 'readable',
      fields: { url: 'https://library.example.org/join?token=abc', labels: ['Choose a password'] },
    },
    `<input value="[vault password removed: ${account}]">`,
    false,
  ]);

  const names = await readdir(folder);

  expect(names).toStrictEqual([dumpName]);
});

test('it dots out a password that the page echoes in the report and in the dump, in each form', async () => {
  const ctx = await setupTest();

  ctx.guest.state.answerFill = (request) => {
    const sent = request.fields.find((field) => field.role === 'new_password')?.value ?? '';
    const encoded = encodeURIComponent(sent);

    const report: FillReport = {
      url: `https://library.example.org/join?pw=${encoded}`,
      frames: [{ origin: 'https://library.example.org', isAllowed: true }],
      fields: [
        {
          element: 'E1',
          tag: 'input',
          type: 'password',
          name: sent,
          id: sent,
          autocomplete: null,
          label: `Choose ${sent}`,
          frameOrigin: 'https://library.example.org',
          formAction: null,
          isVisible: true,
          role: 'new_password',
          skipped: null,
        },
      ],
      error: `the page said ${sent}`,
    };

    ctx.guest.state.inspectReply = {
      kind: 'inspected',
      ok: true,
      report,
      dump: {
        files: [
          {
            name: 'requests.txt',
            base64: Buffer.from(`GET https://library.example.org/join?pw=${encoded}`).toString(
              'base64',
            ),
          },
        ],
      },
    };

    return { ...ctx.signedIn, isNavigated: false, report };
  };

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const password = await ctx.readSecret(account);

  const [failed] = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['account.fill_failed'],
    order: 'newest',
    limit: 1,
  });

  invariant(failed, 'a fill_failed record was written');

  const [name] = await readdir(getTestDumpFolder(ctx.api));

  invariant(name !== undefined, 'a dump was written');

  const packed = await Bun.file(join(getTestDumpFolder(ctx.api), name)).bytes();

  const files = await new Bun.Archive(Bun.zstdDecompressSync(packed)).files();

  const requests = await files.get('requests.txt')?.text();

  const held = JSON.stringify([failed.record.payload, failed.record.erasable, requests]);

  expect([
    held.includes(password),
    held.includes(encodeURIComponent(password)),
    requests,
  ]).toStrictEqual([
    false,
    false,
    `GET https://library.example.org/join?pw=[vault password removed: ${account}]`,
  ]);
});

test('it deletes the dump of a failed fill when its record is forgotten', async () => {
  const ctx = await setupTest();

  const report = { url: 'https://library.example.org/join', frames: [], fields: [], error: null };

  ctx.guest.state.fillReply = { ...ctx.signedIn, isNavigated: false, report };

  ctx.guest.state.inspectReply = {
    kind: 'inspected',
    ok: true,
    report,
    dump: { files: [{ name: 'report.json', base64: Buffer.from('{}').toString('base64') }] },
  };

  await ctx.runCall('account.sign_up', ctx.signUpInput);

  const [failed] = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['account.fill_failed'],
    limit: 1,
  });

  invariant(failed, 'a fill_failed record was written');

  const folder = getTestDumpFolder(ctx.api);

  const before = await readdir(folder);

  await removeFillDump({ log: ctx.api.vault.context.log }, failed.record.sequence);

  const after = await readdir(folder);

  expect([before, after]).toStrictEqual([[expect.stringMatching(/\.tar\.zst$/u)], []]);
});

test('it leaves the new entry ready when another entry holds a password that equals the status word', async () => {
  const ctx = await setupTest();

  await ctx.api.vault.addEntry({
    label: 'an entry whose password is a status word',
    origins: ['https://other.example.org'],
    username: null,
    password: 'signed_in',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  });

  const response = await ctx.runCall('account.sign_up', ctx.signUpInput);

  const account = ctx.readSignedUpAccount(response);

  const facts = await ctx.api.vault.readEntryFacts(account);

  expect(facts?.state).toBe('ready');
});
