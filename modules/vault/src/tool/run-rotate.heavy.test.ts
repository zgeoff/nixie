import { expect, test } from 'bun:test';
import { readdir, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { getTestDumpFolder, startTestAccountTools } from '../test-utils';

async function setupTest() {
  const tools = await startTestAccountTools();

  const old = 'Old-password-4471';

  const report = {
    url: 'https://library.example.org/password',
    frames: [],
    fields: [],
    error: null,
  };

  tools.guest.state.url = 'https://library.example.org/password';

  const addEntry = async (isAssistantOwned: boolean) => {
    const added = await writeEntryAdd(tools.api.vault.context, {
      label: 'library card',
      origins: ['https://library.example.org'],
      username: 'nix@example.net',
      password: old,
      group: undefined,
      isAssistantOwned,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the entry is added');

    const input = { tab: tools.guest.tab, account: added.account, submit: 'E4' };

    return { account: added.account, input };
  };

  const stay = () => {
    tools.guest.state.fillReply = { ...tools.signedIn, isNavigated: false, report };
  };

  const readNewPassword = () =>
    tools.readFill().fields.find((field) => field.role === 'new_password')?.value ?? '';

  return { ...tools, old, report, addEntry, stay, readNewPassword };
}

test('it fills the current password and a new one, and swaps the secret when the page navigated', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.fillReply = { ...ctx.signedIn, filled: ['current_password', 'new_password'] };

  const response = await ctx.runCall('account.rotate', entry.input);

  const sent = ctx.readFill().fields;

  const secret = await ctx.readSecret(entry.account);

  expect([response, sent[0], sent[1]?.role, secret]).toStrictEqual([
    {
      kind: 'success',
      result: expect.objectContaining({ status: 'changed', account: entry.account }),
    },
    { role: 'current_password', value: ctx.old },
    'new_password',
    sent[1]?.value,
  ]);

  expect(secret).not.toBe(ctx.old);
});

test('it keeps the old secret and shows the new password nowhere when the page stays', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.stay();

  const response = await ctx.runCall('account.rotate', entry.input);

  const sent = ctx.readNewPassword();

  const secret = await ctx.readSecret(entry.account);
  const records = await ctx.readEveryRecord();

  expect([
    response,
    secret,
    JSON.stringify(response).includes(sent),
    records.includes(sent),
  ]).toStrictEqual([
    {
      kind: 'success',
      result: expect.objectContaining({ status: 'filled', account: entry.account }),
    },
    ctx.old,
    false,
    false,
  ]);
});

test('it dots out the discarded new password when the page echoes it', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.answerFill = (request) => ({
    ...ctx.signedIn,
    isNavigated: false,
    report: ctx.report,
    page: {
      ...ctx.signedIn.page,
      text: `You chose ${request.fields.find((field) => field.role === 'new_password')?.value ?? ''}, which is too weak`,
    },
  });

  const response = await ctx.runCall('account.rotate', entry.input);

  const sent = ctx.readNewPassword();

  expect([sent.length, JSON.stringify(response).includes(sent)]).toStrictEqual([24, false]);
});

test('it keeps the discarded new password out of the dump of a rotate that failed', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.answerFill = (request) => {
    const sent = request.fields.find((field) => field.role === 'new_password')?.value ?? '';

    ctx.guest.state.inspectReply = {
      kind: 'inspected',
      ok: true,
      report: ctx.report,
      dump: {
        files: [
          { name: 'frame-0.html', base64: Buffer.from(`${ctx.old} ${sent}`).toString('base64') },
        ],
      },
    };

    return { ...ctx.signedIn, isNavigated: false, report: ctx.report };
  };

  await ctx.runCall('account.rotate', entry.input);

  const sent = ctx.readNewPassword();
  const folder = getTestDumpFolder(ctx.api);

  const [name] = await readdir(folder);

  invariant(name !== undefined, 'a dump was written');

  const packed = await Bun.file(join(folder, name)).bytes();

  const files = await new Bun.Archive(Bun.zstdDecompressSync(packed)).files();

  const html = await files.get('frame-0.html')?.text();

  expect([html, html?.includes(sent)]).toStrictEqual([
    `[vault password removed: ${entry.account}] [vault password removed: ${entry.account}]`,
    false,
  ]);
});

test('it keeps the old password out of the result, the record and the dump when the vault password changed during the rotate', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  const report = { ...ctx.report, error: `the page said ${ctx.old}` };

  ctx.guest.state.answerFill = async () => {
    await ctx.api.vault.updateEntry({
      account: entry.account,
      group: undefined,
      password: 'Edited-by-the-user-5521',
      guard: () => Promise.resolve(true),
    });

    ctx.guest.state.inspectReply = {
      kind: 'inspected',
      ok: true,
      report,
      dump: { files: [{ name: 'frame-0.html', base64: Buffer.from(ctx.old).toString('base64') }] },
    };

    return {
      ...ctx.signedIn,
      isNavigated: false,
      report,
      page: { ...ctx.signedIn.page, text: `Your current password ${ctx.old} is wrong` },
    };
  };

  const response = await ctx.runCall('account.rotate', entry.input);

  const [failed] = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    kinds: ['account.fill_failed'],
    order: 'newest',
    limit: 1,
  });

  invariant(failed, 'a fill_failed record was written');

  const folder = getTestDumpFolder(ctx.api);

  const [name] = await readdir(folder);

  invariant(name !== undefined, 'a dump was written');

  const packed = await Bun.file(join(folder, name)).bytes();

  const files = await new Bun.Archive(Bun.zstdDecompressSync(packed)).files();

  const html = await files.get('frame-0.html')?.text();

  expect([
    JSON.stringify(response).includes(ctx.old),
    JSON.stringify(failed.record).includes(ctx.old),
    html,
  ]).toStrictEqual([false, false, `[vault password removed: ${entry.account}]`]);
});

test('it keeps the old password out of a refusal whose report echoes it after the vault password changed', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.answerFill = async () => {
    await ctx.api.vault.updateEntry({
      account: entry.account,
      group: undefined,
      password: 'Edited-by-the-user-5521',
      guard: () => Promise.resolve(true),
    });

    return {
      kind: 'fill-refused',
      ok: false,
      reason: 'no_field',
      origin: 'https://library.example.org',
      hasFilled: false,
      stoppedAt: 'checks',
      report: { ...ctx.report, error: `the page said ${ctx.old}` },
    };
  };

  const response = await ctx.runCall('account.rotate', entry.input);

  expect([response.kind, JSON.stringify(response).includes(ctx.old)]).toStrictEqual([
    'refused',
    false,
  ]);
});

test('it rotates the password of an account the assistant did not make', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(false);

  ctx.guest.state.fillReply = { ...ctx.signedIn, filled: ['current_password', 'new_password'] };

  const response = await ctx.runCall('account.rotate', entry.input);

  expect(response).toStrictEqual({
    kind: 'success',
    result: expect.objectContaining({ status: 'changed', account: entry.account }),
  });
});

test.each([
  { title: 'an account the assistant made', isAssistantOwned: true, createdBy: 'nixie' },
  { title: 'an account the assistant did not make', isAssistantOwned: false, createdBy: 'user' },
])('it sets createdBy to $createdBy for $title', async (row) => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(row.isAssistantOwned);
  const resolved = await ctx.resolveInput('account.rotate', entry.input);

  expect(resolved).toStrictEqual({ ...entry.input, createdBy: row.createdBy });
});

test.each([
  { title: 'an account the assistant made', isAssistantOwned: true, outcome: 'allow' },
  { title: 'an account the assistant did not make', isAssistantOwned: false, outcome: 'ask' },
])('it decides a rotation of $title as $outcome under the shipped starter rules', async (row) => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(row.isAssistantOwned);
  const input = await ctx.resolveInput('account.rotate', entry.input);
  const prepared = await ctx.prepareReady('account.rotate', input);

  const declaration = ctx.accounts.tools.find(
    (tool) => tool.name === 'account.rotate',
  )?.declaration;

  invariant(declaration, 'the rotate tool declares its effects');

  const decide = readStarterDecisionPoint(() => declaration);

  const decided = await decide(
    buildPolicyCall({
      tool: 'account.rotate',
      toolList: ['account.rotate'],
      args: input,
      destinations: prepared.destinations.map((value) => ({ value })),
      ...(prepared.entryGroup === undefined ? {} : { entryGroup: prepared.entryGroup }),
    }),
  );

  expect(decided.decision.outcome).toBe(row.outcome);
});

test.each([
  { title: 'a maxLength of 7', rules: { maxLength: 7 } },
  { title: 'a maxLength of 65', rules: { maxLength: 65 } },
])('it refuses BAD_RULES for $title, with no card', async (row) => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  const prepared = await ctx.prepare('account.rotate', {
    ...entry.input,
    passwordRules: row.rules,
  });

  expect(prepared).toMatchObject({ refusalCode: 'BAD_RULES' });
});

test('it keeps an edit that the user made while the browser worked, and refuses the rotate', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.answerFill = async () => {
    await ctx.api.vault.updateEntry({
      account: entry.account,
      group: undefined,
      password: 'Edited-by-the-user-5521',
      guard: () => Promise.resolve(true),
    });

    return { ...ctx.signedIn, filled: ['current_password', 'new_password'] };
  };

  const response = await ctx.runCall('account.rotate', entry.input);
  const secret = await ctx.readSecret(entry.account);

  expect([response, secret]).toStrictEqual([
    { kind: 'refused', reason: expect.stringMatching(/^ENTRY_CHANGED: /u) },
    'Edited-by-the-user-5521',
  ]);
});

test('it makes the new password no longer than the rules say', async () => {
  const ctx = await setupTest();
  const entry = await ctx.addEntry(true);

  ctx.guest.state.fillReply = { ...ctx.signedIn, filled: ['new_password'] };

  await ctx.runCall('account.rotate', { ...entry.input, passwordRules: { maxLength: 10 } });

  expect(ctx.readNewPassword()).toHaveLength(10);
});

test('it keeps only the newest dumps', async () => {
  const ctx = await setupTest();

  const kept = ctx.api.vault.context.settings.dumpsKept;
  const dump = { files: [{ name: 'report.json', base64: Buffer.from('{}').toString('base64') }] };
  const secrets = { guard: ctx.api.vault.guard, extra: [] };
  const folder = getTestDumpFolder(ctx.api);
  const names: string[] = [];

  for (let index = 0; index < kept + 2; index += 1) {
    const name = await ctx.api.vault.writeDump(dump, secrets);

    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, index));

    await utimes(join(folder, name), at, at);

    names.push(name);
  }

  const left = await readdir(folder);

  expect(left.toSorted()).toStrictEqual(names.slice(2).toSorted());
});
