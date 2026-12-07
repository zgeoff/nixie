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
import {
  seedLegacyEntry,
  seedLockKey,
  seedSealedEntry,
  startTestVault,
} from '@heynixie/vault/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { sql } from 'kysely';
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

// what the web client sends beside a call that opens an entry locked for its own passkeys
interface LegacyTap {
  readonly passkey: Tap['passkey'];
  readonly prf: { readonly credentialID: string; readonly output: string };
}

// locks an entry of the vault so that the passkey with the credential opens it
type LockEntry = (
  context: Parameters<typeof seedSealedEntry>[0],
  account: string,
  credentialID: string,
) => Promise<unknown>;

// No sweep runs here, so a key that a pause barred stays in the vault's memory until a reader of it
// checks the action, as it does when a task resumes before the sweep that its commits start.
async function setupTest() {
  const origin = 'https://nixie.example.org';

  // the clock that the vault reads, so a test moves the time a held key lives by
  const clock = createFakeClock({ startMs: 1_000_000 });

  const api = await startTestVault(undefined, { writerClock: clock });

  // what happens once a tap has opened an entry's key and before the rest of its answer, which a
  // test sets to move the clock inside the answer's transaction
  const answer: { afterOpen: () => void } = { afterOpen: () => {} };

  freshTapChecks.add('vault', {
    ...api.vault.freshTap,
    open: async (tx, request) => {
      const refusal = await api.vault.freshTap.open(tx, request);

      answer.afterOpen();

      return refusal;
    },
  });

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
  const createSealedEntry = async (lockEntry: LockEntry = seedSealedEntry) => {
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

    await lockEntry(api.vault.context, added.account, passkey.authenticator.credentialID);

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

      // the tap for an entry locked for its own passkeys: the PRF output on the entry's own salt
      tapLegacy: async (binding: Binding) => {
        const issued = await client.passkeys.challenge({ for: binding });
        const assertion = await passkey.authenticator.assert(issued.options, { origin });

        const output = new Bun.CryptoHasher('sha256')
          .update(`${assertion.id}:${issued.prfSalt ?? 'none'}`)
          .digest()
          .toBase64({ alphabet: 'base64url' });

        return { passkey: assertion, prf: { credentialID: assertion.id, output } };
      },

      // whether a challenge to reveal the entry carries its entry key, sealed to the lock public key
      probeSealed: async () => {
        const issued = await client.passkeys.challenge({
          for: { kind: 'locked_answer', account: added.account, op: 'reveal' },
        });

        return issued.lock?.entryKey !== undefined;
      },
      readVersion: async () => {
        const now = await api.vault.readEntryFacts(added.account);

        return now?.version;
      },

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
    answer,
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

        const [prf] = await seedLegacyEntry(api.vault.context, added.account, [
          passkey.authenticator.credentialID,
        ]);

        invariant(prf !== undefined, 'the entry is locked for the passkey');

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
      sealedAction: async (lockEntry?: LockEntry) => {
        const entry = await createSealedEntry(lockEntry);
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
          answerHold: (tap: Tap | LegacyTap) =>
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
          approve: (proposal: ProposalRef, tap: Tap | LegacyTap) =>
            entry.client.approvals.answerProposal({
              ...proposal,
              choice: 'approve',
              clientActionID: crypto.randomUUID(),
              ...tap,
            }),
        };
      },

      // a sign-in on a sealed entry whose one attempt ended with an unknown outcome
      sealedUnknownAction: async (lockEntry?: LockEntry) => {
        const entry = await createSealedEntry(lockEntry);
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
          retry: (tap: Tap | LegacyTap) =>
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

test('it moves an entry locked for its own passkeys onto the lock key pair when an approval opens it, keeps the version the approval named, and runs the action once', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  const proposal = await action.holdForAsk(action.version);
  const wasSealed = await action.probeSealed();
  const tap = await action.tapLegacy({ kind: 'locked_answer', op: 'answer', ...proposal });

  await action.approve(proposal, tap);

  const isSealed = await action.probeSealed();

  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({
    wasSealed,
    isSealed,
    version: await action.readVersion(),
    runs: ctx.runs,
    status: done.status,
  }).toStrictEqual({
    wasSealed: false,
    isSealed: true,
    version: action.version,
    runs: [action.actionID],
    status: 'done',
  });
});

test('it moves an entry locked for its own passkeys onto the lock key pair when the approval that opened its key reaches the move 2 minutes later', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  const proposal = await action.holdForAsk(action.version);
  const tap = await action.tapLegacy({ kind: 'locked_answer', op: 'answer', ...proposal });

  ctx.answer.afterOpen = () => {
    ctx.clock.advance(120_000);
  };

  await action.approve(proposal, tap);

  const isSealed = await action.probeSealed();

  expect(isSealed).toBe(true);
});

test('it returns the stored approval to a replay of an approval that moved an entry, when no key can be reserved', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  const proposal = await action.holdForAsk(action.version);
  const tap = await action.tapLegacy({ kind: 'locked_answer', op: 'answer', ...proposal });

  const answer = {
    ...proposal,
    choice: 'approve' as const,
    clientActionID: '0b6f1c52-7d3e-4a55-9c1e-2f8a4d6b9e10',
    ...tap,
  };

  const approved = await action.client.approvals.answerProposal(answer);

  // a reservation marks a key ID, so a refused insert fails every reservation after the approval
  await sql`
    create trigger refuse_key_mark before insert on vault_key_marks
    begin select raise(abort, 'no key is marked'); end
  `.execute(ctx.api.writer.db);

  const replayed = await action.client.approvals.answerProposal(answer);

  expect(replayed).toStrictEqual(approved);
});

test('it commits no approval, and leaves the entry locked for its own passkeys, when the move onto the lock key pair fails', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  const proposal = await action.holdForAsk(action.version);
  const tap = await action.tapLegacy({ kind: 'locked_answer', op: 'answer', ...proposal });

  // the move removes the entry's wrappers, so a refused delete fails the move inside its transaction
  await sql`
    create trigger refuse_wrapper_delete before delete on locked_wrappers
    begin select raise(abort, 'the wrappers stay'); end
  `.execute(ctx.api.writer.db);

  const failure = await action.approve(proposal, tap).catch((error: unknown) => error);
  const listed = await action.client.approvals.listItems();

  expect({
    failure,
    waiting: listed.items.map((item) => item.proposal.proposalID),
    isSealed: await action.probeSealed(),
    next: await ctx.claimNext(),
  }).toMatchObject({
    failure: { code: 'INTERNAL_SERVER_ERROR' },
    waiting: [proposal.proposalID],
    isSealed: false,
    next: null,
  });
});

test('it moves an entry locked for its own passkeys onto the lock key pair when a tap releases the action that waits for it, and runs the action once', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  await ctx.runNext();

  const tap = await action.tapLegacy({
    kind: 'locked_answer',
    op: 'resume',
    actionID: action.actionID,
  });

  await action.answerHold(tap);

  const isSealed = await action.probeSealed();

  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({
    isSealed,
    version: await action.readVersion(),
    runs: ctx.runs,
    status: done.status,
  }).toStrictEqual({
    isSealed: true,
    version: action.version,
    runs: [action.actionID],
    status: 'done',
  });
});

test('it moves an entry locked for its own passkeys onto the lock key pair when a retry after an unknown outcome opens it, and runs the action once more', async () => {
  const ctx = await setupTest();

  const action = await ctx.seed.sealedUnknownAction((context, account, credentialID) =>
    seedLegacyEntry(context, account, [credentialID]),
  );

  const tap = await action.tapLegacy({
    kind: 'locked_answer',
    op: 'resume',
    actionID: action.actionID,
  });

  await action.retry(tap);

  const isSealed = await action.probeSealed();

  await ctx.runNext();

  const done = await ctx.readAction(action.actionID);

  expect({ isSealed, runs: ctx.runs, status: done.status }).toStrictEqual({
    isSealed: true,
    runs: [action.actionID],
    status: 'done',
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

test('it gives a running attempt its key until the attempt ends, past 2 minutes after the tap', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const seen: boolean[] = [];

  ctx.attempt.during = () => {
    ctx.clock.advance(120_000);
    seen.push(ctx.api.vault.readHeldKey(action.entryID) !== null);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([true]);
});

test('it dots a locked secret out for the guard while its attempt runs past 2 minutes, and no longer once the attempt ends', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const result = { text: 'Your password is Qv8-plain-password-32.' };
  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    ctx.clock.advance(120_000);

    const late = await ctx.api.vault.guard.redactResult(result);

    seen.push(late);
  };

  await ctx.runNext();

  const after = await ctx.api.vault.guard.redactResult(result);

  expect([...seen, after]).toStrictEqual([{ text: 'Your password is ••••••••.' }, result]);
});

test('it saves a new password that an attempt seals with its key after running past 2 minutes', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.sealedAction();

  await ctx.runNext();

  const tap = await action.openTap();

  await action.answerHold(tap);

  const result = { text: 'Your new password is Qv8-fresh-password-34.' };
  const seen: unknown[] = [];

  ctx.attempt.during = async () => {
    ctx.clock.advance(120_000);

    const key = ctx.api.vault.readHeldKey(action.entryID);

    invariant(key !== null, 'the attempt holds the key');

    const updated = await ctx.api.vault.updateEntry({
      account: action.account,
      group: undefined,
      password: 'Qv8-fresh-password-34',
      key,
      guard: () => Promise.resolve(true),
    });

    const dotted = await ctx.api.vault.guard.redactResult(result);

    seen.push(updated, dotted);
  };

  await ctx.runNext();

  expect(seen).toStrictEqual([{ kind: 'updated' }, { text: 'Your new password is ••••••••.' }]);
});
