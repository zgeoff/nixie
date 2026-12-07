import { expect, onTestFinished, test } from 'bun:test';
import { claimAction, runActionAttempt } from '@heynixie/actions';
import type { ActionAttemptOptions } from '@heynixie/actions';
import {
  buildActionSeeder,
  createTestStep,
  queueTestAction,
  readTestAction,
} from '@heynixie/actions/test-utils';
import { readAllPasskeys } from '@heynixie/api';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { defaultProposalConfig, freshTapChecks } from '@heynixie/proposals';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import { seedLockKey, seedSealedEntry, startTestVault } from '@heynixie/vault/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { dropFreshTaps } from './drop-fresh-taps';
import { withFreshTapCheck } from './with-fresh-tap-check';

type Client = ReturnType<typeof buildTestClient>;

type Binding = Parameters<Client['passkeys']['challenge']>[0]['for'];

interface ProposalRef {
  readonly proposalID: string;
  readonly actionHash: string;
}

// what the web client sends beside a call that opens a sealed entry
interface Tap {
  readonly passkey: NonNullable<Parameters<Client['vault']['reveal']>[0]['passkey']>;
  readonly entryKey: string;
}

// No sweep runs here, so a key that a pause barred stays in the vault's memory until a reader of it
// checks the action, as it does when a task resumes before the sweep that its commits start.
async function setupTest() {
  const origin = 'https://nixie.example.org';

  // the clock that the vault reads, so a test moves the time a held key lives by
  const clock = createFakeClock({ startMs: 1_000_000 });

  const api = await startTestVault(undefined, { writerClock: clock });

  freshTapChecks.add('vault', api.vault.freshTap);

  onTestFinished(() => {
    freshTapChecks.clear();
  });

  const runs: string[] = [];

  // what an attempt does while it holds its key, which a test sets to read the key in mid-attempt
  const attempt: { during: () => void | Promise<void> } = { during: () => {} };

  const connector: ActionConnector = {
    run: (call) =>
      api.vault.holdTap(call.actionID, async () => {
        runs.push(call.actionID);

        await attempt.during();

        return { kind: 'success', result: {} };
      }),
  };

  const options = {
    connectors: new Map([['account.sign_in', connector]]),
    leaseMs: 60_000,
    checkAttempt: withFreshTapCheck(
      () => Promise.resolve({ kind: 'go', destinations: [] }),
      api.writer.db,
    ),
    onAttemptEnd: dropFreshTaps,
  } satisfies ActionAttemptOptions;

  // An entry sealed to the lock public key, the device and the passkey that holds a lock copy, and
  // the tap that the web client gives for a check on the entry: the passkey's lock copy from the
  // challenge opens the lock private key, which opens the entry key.
  const createSealedEntry = async () => {
    const added = await api.vault.addEntry({
      label: 'tool library',
      origins: ['https://tools.example.org'],
      username: 'nix@example.net',
      password: 'Qv8-plain-password-32',
      group: undefined,
      isAssistantOwned: false,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the entry is added');

    const laptop = await createDeviceSession(api.context, 'laptop');
    const passkey = await seedPasskey(api.context, { caller: laptop.caller, origin });

    const client = buildTestClient(api.url, laptop.token, origin);

    const seeded = await seedLockKey(api.vault.context, passkey.authenticator.credentialID);

    await seedSealedEntry(api.vault.context, added.account);

    const facts = await api.vault.readEntryFacts(added.account);

    invariant(facts !== null, 'the entry exists');

    const open = async (binding: Binding): Promise<Tap> => {
      const issued = await client.passkeys.challenge({ for: binding });
      const assertion = await passkey.authenticator.assert(issued.options, { origin });

      const copy = issued.lock?.copies.find((held) => held.credentialID === assertion.id);

      invariant(
        issued.lock?.entryKey !== undefined && copy !== undefined,
        'the challenge has the sealed entry key and the passkey its copy',
      );

      const privateKey = await seeded.lock.openCopy(copy.wrapped, seeded.wrapOf(assertion.id));

      return {
        passkey: assertion,
        entryKey: await seeded.lock.openEntryKey(issued.lock.entryKey, privateKey),
      };
    };

    return {
      account: added.account,
      entryID: facts.entryID,
      version: facts.version,
      client,
      open,

      // a new password, which raises the entry's version and keeps it sealed
      changePassword: async () => {
        const fields = { account: added.account, secret: { password: 'Qv8-other-password-33' } };

        const tap = await open({
          kind: 'locked_answer',
          account: added.account,
          op: 'update',
          fields,
        });

        await client.vault.update({ ...fields, ...tap });
      },

      // what a passed tap leaves behind: its audit record, the passkey's counter and last use, and
      // the window it opens
      readTapTraces: async () => {
        const records = await readRecords(api.context.log, { afterSequence: 0 });
        const rows = await readAllPasskeys(api.writer.db);

        const row = rows.find((candidate) => candidate.passkey_id === passkey.passkeyID);

        invariant(row !== undefined, 'the passkey exists');

        return {
          kinds: records.map((record) => record.record.kind),
          signCount: row.sign_count,
          lastUsedAt: row.last_used_at,
          openWindows: api.context.passkeys.windows.size,
        };
      },
    };
  };

  return {
    api,
    clock,
    attempt,
    runs,
    readAction: (actionID: string) => readTestAction(api.writer, actionID),
    runNext: async () => {
      const lease = await claimAction(api.context, { holder: 'runner-a', leaseMs: 60_000 });

      invariant(lease !== null, 'an action is due');

      await runActionAttempt(api.context, lease, options);
    },
    seed: {
      // a sign-in on a locked entry, queued with the key that a tap opened for it
      tappedLockedAction: async () => {
        const added = await api.vault.addEntry({
          label: 'library card',
          origins: ['https://library.example.org'],
          username: 'nix@example.net',
          password: 'Qv8-plain-password-31',
          group: undefined,
          isAssistantOwned: false,
          guard: () => Promise.resolve(true),
        });

        invariant(added.kind === 'added', 'the entry is added');

        const laptop = await createDeviceSession(api.context, 'laptop');
        const passkey = await seedPasskey(api.context, { caller: laptop.caller, origin });

        const prf = {
          credentialID: passkey.authenticator.credentialID,
          output: crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' }),
        };

        const locked = await api.vault.lockEntry({
          account: added.account,
          prf,
          guard: () => Promise.resolve(true),
        });

        invariant(locked.kind === 'locked', 'the entry is locked');

        const step = await createTestStep(api.context);

        const queued = await queueTestAction(api.context, {
          step,
          tool: 'account.sign_in',
          actionHash: 'sha256:sign-in-1',
          arguments: { account: added.account },
          decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
        });

        const refusal = await withWriteTransaction(api.writer, (tx) =>
          api.vault.freshTap.open(tx, {
            target: { actionID: queued.actionID, subject: added.account, revision: null },
            credentialID: prf.credentialID,
            prf,
          }),
        );

        invariant(refusal === null, 'the tap opened the key');

        return { actionID: queued.actionID, step };
      },

      // A sign-in on an entry sealed to the lock public key, queued with no key held, and the tap
      // that the web client answers its hold with.
      sealedAction: async () => {
        const entry = await createSealedEntry();
        const step = await createTestStep(api.context);

        const queued = await queueTestAction(api.context, {
          step,
          tool: 'account.sign_in',
          actionHash: 'sha256:sign-in-2',
          arguments: { account: entry.account },
          decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
        });

        return {
          ...entry,
          actionID: queued.actionID,
          openTap: () =>
            entry.open({ kind: 'locked_answer', op: 'resume', actionID: queued.actionID }),
          answerHold: (tap: Tap) =>
            entry.client.approvals.answerLockedHold({
              actionID: queued.actionID,
              clientActionID: crypto.randomUUID(),
              ...tap,
            }),

          // A rule that now asks about the action holds it under a proposal, as an attempt check
          // does. The window names the entry version that the approval then covers.
          holdForAsk: async (entryVersion: number) => {
            const lease = await claimAction(api.context, { holder: 'runner-a', leaseMs: 60_000 });

            invariant(lease !== null, 'the action is due');

            await runActionAttempt(api.context, lease, {
              ...options,
              checkAttempt: () =>
                Promise.resolve({
                  kind: 'ask',
                  cause: 'ask_rule',
                  destinations: [],
                  proposalID: queued.actionID,
                  proposal: {
                    definitions: api.context.definitions(),
                    thread: step.lease.workID,
                    callSequence: 1,
                    tool: 'account.sign_in',
                    effects: ['send'],
                    cause: 'ask_rule',
                    actionHash: 'sha256:sign-in-2',
                    input: { account: entry.account },
                    expectWindow: {
                      account: entry.account,
                      origin: 'https://tools.example.org',
                      entryVersion,
                    },
                    destinations: [],
                    reopen: { proposalID: queued.actionID, actionID: queued.actionID },
                  },
                }),
              proposalConfig: defaultProposalConfig,
            });

            const listed = await entry.client.approvals.listItems();

            const [item] = listed.items;

            invariant(item, 'the held action waits for an answer');

            return {
              proposalID: item.proposal.proposalID,
              actionHash: item.proposal.actionHash,
            };
          },
          approve: (proposal: ProposalRef, tap: Tap) =>
            entry.client.approvals.answerProposal({
              ...proposal,
              choice: 'approve',
              clientActionID: crypto.randomUUID(),
              ...tap,
            }),
        };
      },

      // a sign-in on a sealed entry whose one attempt ended with an unknown outcome
      sealedUnknownAction: async () => {
        const entry = await createSealedEntry();
        const step = await createTestStep(api.context);

        const unknown = await buildActionSeeder({ context: api.context }).unknownAction({
          step,
          tool: 'account.sign_in',
          arguments: { account: entry.account },
        });

        return {
          ...entry,
          actionID: unknown.action_id,
          openTap: () =>
            entry.open({ kind: 'locked_answer', op: 'resume', actionID: unknown.action_id }),
          retry: (tap: Tap) =>
            entry.client.approvals.answerUnknownOutcome({
              actionID: unknown.action_id,
              choice: 'retry',
              clientActionID: crypto.randomUUID(),
              ...tap,
            }),
        };
      },
    },
    claimNext: () => claimAction(api.context, { holder: 'runner-a', leaseMs: 60_000 }),
  };
}

test('it runs an action whose tap still holds its key', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.tappedLockedAction();

  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({ runs: ctx.runs, status: done.status }).toStrictEqual({
    runs: [action.actionID],
    status: 'done',
  });
});

test('it holds for a fresh tap an action whose task paused and resumed before the sweep', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.tappedLockedAction();

  const taskID = action.step.lease.workID;

  await writeTaskControl(ctx.api.context, { taskID, control: 'pause' });

  await writeStepCommit(ctx.api.context, action.step, {
    next: 'wait',
    records: [],
    acknowledged: [],
  });

  await writeTaskControl(ctx.api.context, { taskID, control: 'resume' });

  await ctx.runNext();

  const held = await ctx.readAction(action.actionID);

  expect({
    runs: ctx.runs,
    isTapHeld: held.is_tap_held,
    attempts: held.attempt_count,
    status: held.status,
  }).toStrictEqual({ runs: [], isTapHeld: 1, attempts: 0, status: 'pending' });
});

test('it runs once an action on a sealed entry that a tap with the entry key released', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const runsWhileHeld = [...ctx.runs];

  const tap = await action.openTap();

  await action.answerHold(tap);
  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({
    runsWhileHeld,
    runs: ctx.runs,
    status: done.status,
    next: await ctx.claimNext(),
  }).toStrictEqual({ runsWhileHeld: [], runs: [action.actionID], status: 'done', next: null });
});

test('it keeps holding an action on a sealed entry whose tap brought a key that does not open the entry', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  const wrongKey = new Uint8Array(32)
    .fill(41)
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  const refusal = await action
    .answerHold({ ...tap, entryKey: wrongKey })
    .catch((error: unknown) => error);

  const held = await ctx.readAction(action.actionID);

  expect({
    refusal,
    isTapHeld: held.is_tap_held,
    isKeyHeld: ctx.api.vault.freshTap.isHeld(action.actionID),
  }).toMatchObject({ refusal: { code: 'KEY_MISMATCH' }, isTapHeld: 1, isKeyHeld: false });
});

test('it leaves no record, no passkey use and no window behind a tap whose key does not open the entry', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();
  const before = await action.readTapTraces();

  const refusal = await action
    .answerHold({ ...tap, entryKey: 'not a key' })
    .catch((error: unknown) => error);

  const traces = await action.readTapTraces();

  expect({ refusal, traces }).toMatchObject({ refusal: { code: 'KEY_MISMATCH' }, traces: before });
});

test('it records the passkey use and opens its window for a tap whose key opens the entry', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();
  const before = await action.readTapTraces();

  await action.answerHold(tap);

  const after = await action.readTapTraces();

  expect({
    added: after.kinds.slice(before.kinds.length),
    openWindows: after.openWindows,
  }).toMatchObject({ added: expect.arrayContaining(['passkey.used']), openWindows: 1 });
});

test('it runs once an action on a sealed entry whose approval brought the entry key', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();
  const proposal = await action.holdForAsk(action.version);
  const tap = await action.open({ kind: 'locked_answer', op: 'answer', ...proposal });

  await action.approve(proposal, tap);
  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({ runs: ctx.runs, status: done.status, next: await ctx.claimNext() }).toStrictEqual({
    runs: [action.actionID],
    status: 'done',
    next: null,
  });
});

test('it refuses an approval as entry_changed, before it looks at the key, once the entry changed since the card', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();
  const proposal = await action.holdForAsk(action.version);

  await action.changePassword();

  const tap = await action.open({ kind: 'locked_answer', op: 'answer', ...proposal });
  const before = await action.readTapTraces();

  const refusal = await action
    .approve(proposal, { ...tap, entryKey: 'not a key' })
    .catch((error: unknown) => error);

  expect({ refusal, traces: await action.readTapTraces() }).toMatchObject({
    refusal: { code: 'NOT_ALLOWED', data: { reason: 'entry_changed' } },
    traces: before,
  });
});

test('it runs once more an action on a sealed entry whose retry after an unknown outcome brought the entry key', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedUnknownAction();
  const tap = await action.openTap();

  await action.retry(tap);
  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({ runs: ctx.runs, status: done.status, next: await ctx.claimNext() }).toStrictEqual({
    runs: [action.actionID],
    status: 'done',
    next: null,
  });
});

test('it refuses a retry after an unknown outcome with KEY_MISMATCH and leaves the action waiting', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedUnknownAction();
  const tap = await action.openTap();

  const wrongKey = new Uint8Array(32)
    .fill(43)
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  const refusal = await action
    .retry({ ...tap, entryKey: wrongKey })
    .catch((error: unknown) => error);

  const waiting = await ctx.readAction(action.actionID);

  expect({ refusal, status: waiting.status }).toMatchObject({
    refusal: { code: 'KEY_MISMATCH' },
    status: 'unknown',
  });
});

test('it gives a running attempt its key until 2 minutes after the tap, and none from then on', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const seen: boolean[] = [];

  ctx.attempt.during = () => {
    ctx.clock.advance(119_999);
    seen.push(ctx.api.vault.readHeldKey(action.entryID) !== null);
    ctx.clock.advance(1);
    seen.push(ctx.api.vault.readHeldKey(action.entryID) !== null);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([true, false]);
});

test('it opens no locked secret for the guard from 2 minutes after the tap, while the attempt still runs', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const result = { text: 'Your password is Qv8-plain-password-32.' };
  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    ctx.clock.advance(119_999);

    const early = await ctx.api.vault.guard.redactResult(result);

    ctx.clock.advance(1);

    const late = await ctx.api.vault.guard.redactResult(result);

    seen.push(early, late);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([{ text: 'Your password is ••••••••.' }, result]);
});

test('it still dots out a secret that the attempt read before 2 minutes passed, until the attempt ends', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const result = { text: 'Your password is Qv8-plain-password-32.' };
  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    await ctx.api.vault.backend.readSecret(action.entryID, { kind: 'fill' });

    ctx.clock.advance(120_000);

    const late = await ctx.api.vault.guard.redactResult(result);

    seen.push(late);
  };

  await ctx.runNext();

  const after = await ctx.api.vault.guard.redactResult(result);

  expect([...seen, after]).toStrictEqual([{ text: 'Your password is ••••••••.' }, result]);
});

test('it still dots out a new password that the attempt sealed with its key, after 2 minutes passed', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const result = { text: 'Your new password is Qv8-fresh-password-34.' };
  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    const key = ctx.api.vault.readHeldKey(action.entryID);

    invariant(key !== null, 'the attempt holds the key');

    await ctx.api.vault.updateEntry({
      account: action.account,
      group: undefined,
      password: 'Qv8-fresh-password-34',
      key,
      guard: () => Promise.resolve(true),
    });

    ctx.clock.advance(120_000);

    const late = await ctx.api.vault.guard.redactResult(result);

    seen.push(late);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([{ text: 'Your new password is ••••••••.' }]);
});

test('it seals no new password with a key whose 2 minutes pass while the update reads the entry', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    const key = ctx.api.vault.readHeldKey(action.entryID);

    invariant(key !== null, 'the attempt holds the key');

    const updating = ctx.api.vault.updateEntry({
      account: action.account,
      group: undefined,
      password: 'Qv8-fresh-password-34',
      key,
      guard: () => Promise.resolve(true),
    });

    ctx.clock.advance(120_000);

    const updated = await updating;

    seen.push(updated);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([{ kind: 'key_mismatch' }]);
});
