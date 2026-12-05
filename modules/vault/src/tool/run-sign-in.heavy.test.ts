import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createTestStep, queueTestAction } from '@heynixie/actions/test-utils';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { writeEntryAdd } from '../entry/write-entry-add';
import { getTestDumpFolder, startTestAccountTools } from '../test-utils';

async function setupTest() {
  const tools = await startTestAccountTools();

  const password = 'Locked-password-3318';

  const report = {
    url: 'https://library.example.org/login',
    frames: [],
    fields: [],
    error: null,
  };

  // adds an entry and locks it under a passkey's PRF output
  const createLockedEntry = async () => {
    const added = await writeEntryAdd(tools.api.vault.context, {
      label: 'library card',
      origins: ['https://library.example.org'],
      username: 'nix@example.net',
      password,
      group: undefined,
      isAssistantOwned: false,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the entry is added');

    const laptop = await createDeviceSession(tools.api.context, 'laptop');
    const passkey = await seedPasskey(tools.api.context, { caller: laptop.caller });

    const prf = {
      credentialID: passkey.authenticator.credentialID,
      output: crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' }),
    };

    const locked = await tools.api.vault.lockEntry({
      account: added.account,
      prf,
      guard: () => Promise.resolve(true),
    });

    invariant(locked.kind === 'locked', 'the entry is locked');

    const input = { tab: tools.guest.tab, account: added.account, submit: 'E3' };

    // the action that an approval queued, which the tap holds the key for
    const queued = await queueTestAction(tools.api.context, {
      step: await createTestStep(tools.api.context),
      tool: 'account.sign_in',
      actionHash: 'sha256:sign-in-1',
      arguments: input,
      decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
    });

    return {
      input,
      actionID: queued.actionID,
      openTap: async () => {
        const refusal = await withWriteTransaction(tools.api.writer, (tx) =>
          tools.api.vault.freshTap.open(tx, {
            target: { actionID: queued.actionID, subject: added.account, revision: null },
            credentialID: prf.credentialID,
            prf,
          }),
        );

        invariant(refusal === null, 'the tap opened the key');
      },
    };
  };

  return { ...tools, password, report, createLockedEntry };
}

test('it fills a locked entry with the key that the tap held, and the result names no secret', async () => {
  const ctx = await setupTest();
  const entry = await ctx.createLockedEntry();

  await entry.openTap();

  const response = await ctx.runCall('account.sign_in', entry.input, entry.actionID);

  expect({
    sent: ctx.readFill().fields.find((field) => field.role === 'password')?.value,
    isLeaked: JSON.stringify(response).includes(ctx.password),
  }).toStrictEqual({ sent: ctx.password, isLeaked: false });
});

test('it refuses a locked entry with TAP_REQUIRED and fills nothing when the attempt holds no key', async () => {
  const ctx = await setupTest();
  const entry = await ctx.createLockedEntry();
  const response = await ctx.runCall('account.sign_in', entry.input, entry.actionID);

  expect({
    result: JSON.stringify(response),
    fills: ctx.guest.state.requests.filter((request) => request.op === 'fill'),
  }).toStrictEqual({ result: expect.stringContaining('TAP_REQUIRED'), fills: [] });
});

test('it stores a page that echoed the locked secret with dots in its place', async () => {
  const ctx = await setupTest();
  const entry = await ctx.createLockedEntry();

  await entry.openTap();

  ctx.guest.state.answerFill = () => {
    ctx.guest.state.inspectReply = {
      kind: 'inspected',
      ok: true,
      report: ctx.report,
      dump: {
        files: [
          {
            name: 'frame-0.html',
            base64: Buffer.from(`Wrong password ${ctx.password}`).toString('base64'),
          },
        ],
      },
    };

    return { ...ctx.signedIn, isNavigated: false, report: ctx.report };
  };

  await ctx.runCall('account.sign_in', entry.input, entry.actionID);

  const folder = getTestDumpFolder(ctx.api);

  const [name] = await readdir(folder);

  invariant(name !== undefined, 'a dump was written');

  const packed = await Bun.file(join(folder, name)).bytes();

  const files = await new Bun.Archive(Bun.zstdDecompressSync(packed)).files();

  const html = await files.get('frame-0.html')?.text();

  expect(html).toBe('Wrong password ••••••••');
});
