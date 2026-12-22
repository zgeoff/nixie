import { expect, onTestFinished, test } from 'bun:test';
import { claimAction, runActionAttempt } from '@heynixie/actions';
import type { ActionAttemptOptions } from '@heynixie/actions';
import { createTestStep, queueTestAction, readTestAction } from '@heynixie/actions/test-utils';
import { buildTestClient, createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { withWriteTransaction } from '@heynixie/log/records';
import { defaultProposalConfig, freshTapChecks } from '@heynixie/proposals';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import { seedLegacyEntry, startTestVault } from '@heynixie/vault/test-utils';
import { createBackgroundWork } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { dropFreshTaps } from '../action/drop-fresh-taps';
import { withFreshTapCheck } from '../action/with-fresh-tap-check';
import { startVaultTapSweep } from './start-vault-tap-sweep';

async function setupTest() {
  const password = 'Zk3-plain-password-77';
  const origin = 'https://nixie.example.org';

  const api = await startTestVault();

  freshTapChecks.add('vault', api.vault.freshTap);

  onTestFinished(() => {
    freshTapChecks.clear();
  });

  const background = createBackgroundWork({ onError: () => {} });

  onTestFinished(async () => {
    await background.stop(1000);
  });

  await startVaultTapSweep(
    {
      log: () => {},
      apiContext: api.context,
      background,
      cleanup: {
        defer: (undo) => {
          onTestFinished(undo);

          return Promise.resolve();
        },
      },
    },
    { service: api.vault },
  );

  // adds a locked entry and queues an action that signs in to it
  const createLockedAction = async () => {
    const added = await api.vault.addEntry({
      label: 'library card',
      origins: ['https://library.example.org'],
      username: 'nix@example.net',
      password,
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

    return {
      account: added.account,
      actionID: queued.actionID,
      step,

      // the tap that resumes the action, which only the passkey that locked the entry can give
      answerHold: async () => {
        const client = buildTestClient(api.url, laptop.token, origin);

        const issued = await client.passkeys.challenge({
          for: { kind: 'locked_answer', op: 'resume', actionID: queued.actionID },
        });

        const assertion = await passkey.authenticator.assert(issued.options, { origin });

        return client.approvals.answerLockedHold({
          actionID: queued.actionID,
          clientActionID: crypto.randomUUID(),
          passkey: assertion,
          prf,
        });
      },

      // the answer's transaction holds the key that the tap opened, as an approval does
      openTap: async () => {
        const refusal = await withWriteTransaction(api.writer, (tx) =>
          api.vault.freshTap.open(tx, {
            target: { actionID: queued.actionID, subject: added.account, revision: null },
            credentialID: prf.credentialID,
            prf,
          }),
        );

        invariant(refusal === null, 'the tap opened the key');
      },

      // A rule that now asks about the action holds it under a new proposal, as an attempt check does,
      // and the decline of that proposal is the answer the client sends
      holdForAsk: async () => {
        const lease = await claimAction(api.context, { holder: 'runner-a', leaseMs: 60_000 });

        invariant(lease !== null, 'the action is due');

        await runActionAttempt(api.context, lease, {
          connectors: new Map([
            [
              'account.sign_in',
              {
                run: () => Promise.resolve({ kind: 'success', result: {} }),
              } satisfies ActionConnector,
            ],
          ]),
          leaseMs: 60_000,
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
                input: { account: added.account },
                destinations: [],
                reopen: { proposalID: queued.actionID, actionID: queued.actionID },
              },
            }),
          proposalConfig: defaultProposalConfig,
        });
      },
      decline: async () => {
        const client = buildTestClient(api.url, laptop.token, origin);

        const listed = await client.approvals.listItems();

        const [item] = listed.items;

        invariant(item, 'the held action waits for an answer');

        return client.approvals.answerProposal({
          proposalID: item.proposal.proposalID,
          actionHash: item.proposal.actionHash,
          choice: 'decline',
          clientActionID: crypto.randomUUID(),
        });
      },

      readIsHeld: () => api.vault.freshTap.isHeld(queued.actionID),
      waitUntilDropped: () =>
        waitFor(() => {
          expect(api.vault.freshTap.isHeld(queued.actionID)).toBe(false);
        }),
    };
  };

  return { api, password, createLockedAction };
}

test('it keeps the key of an action that still waits for its attempt', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();
  await ctx.api.vault.sweepTaps();

  expect(action.readIsHeld()).toBe(true);
});

test('it drops the key of an action that a stop cancelled', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'stop' });

  await action.waitUntilDropped();
});

test('it drops the key of an action whose task paused before its first attempt', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'pause' });

  await writeStepCommit(ctx.api.context, action.step, {
    next: 'wait',
    records: [],
    acknowledged: [],
  });

  await action.waitUntilDropped();
});

test('it drops the key of an action whose asking proposal was declined', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();
  await action.holdForAsk();
  await ctx.api.vault.sweepTaps();

  invariant(action.readIsHeld(), 'the held action still wants its key before the decline');

  await action.decline();
  await action.waitUntilDropped();
});

test('it drops the key of an entry that was forgotten', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();
  await ctx.api.vault.forgetEntry(action.account, () => Promise.resolve(true), true);

  expect(action.readIsHeld()).toBe(false);
});

test('it ends the access of a running attempt when its entry is forgotten', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();

  const entry = await ctx.api.vault.readEntryFacts(action.account);

  invariant(entry, 'the entry exists');

  const keys = await ctx.api.vault.holdTap(action.actionID, async () => {
    const before = ctx.api.vault.readHeldKey(entry.entryID);

    await ctx.api.vault.forgetEntry(action.account, () => Promise.resolve(true), true);

    return { isHeldBefore: before !== null, isHeldAfter: ctx.api.vault.readHeldKey(entry.entryID) };
  });

  expect(keys).toStrictEqual({ isHeldBefore: true, isHeldAfter: null });
});

test('it cuts out a locked secret only while an attempt holds its key', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();

  const text = `Your password is ${ctx.password}.`;

  const scrubWaiting = await ctx.api.vault.guard.readScrubber();

  const running = await ctx.api.vault.holdTap(action.actionID, async () => {
    const scrub = await ctx.api.vault.guard.readScrubber();

    return scrub(text);
  });

  expect({ waiting: scrubWaiting(text), running }).toStrictEqual({
    waiting: text,
    running: `Your password is [vault password removed: ${action.account}].`,
  });
});

test('it holds a retry for a fresh tap after a real locked attempt, and the tap resumes it with a key', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();
  const entry = await ctx.api.vault.readEntryFacts(action.account);

  invariant(entry, 'the entry exists');

  const keys: boolean[] = [];

  // an attempt that sweeps while it runs, and that the site refuses at first
  const connector: ActionConnector = {
    retryDelaysMs: [1000],
    run: (call) =>
      ctx.api.vault.holdTap(call.actionID, async () => {
        await ctx.api.vault.sweepTaps();

        keys.push(ctx.api.vault.readHeldKey(entry.entryID) !== null);

        return keys.length === 1
          ? { kind: 'refused_retryable', reason: 'the computer is busy' }
          : { kind: 'success', result: {} };
      }),
  };

  const options = {
    connectors: new Map([['account.sign_in', connector]]),
    leaseMs: 60_000,
    checkAttempt: withFreshTapCheck(
      () => Promise.resolve({ kind: 'go', destinations: [] }),
      ctx.api.writer.db,
    ),
    onAttemptEnd: dropFreshTaps,
  } satisfies ActionAttemptOptions;

  const runNext = async () => {
    const lease = await claimAction(ctx.api.context, { holder: 'runner-a', leaseMs: 60_000 });

    invariant(lease !== null, 'an action is due');

    await runActionAttempt(ctx.api.context, lease, options);
  };

  await action.openTap();

  await runNext();

  // well inside the tap's lifetime, so only the end of the attempt can have dropped its key
  ctx.api.clock.advance(1000);

  await runNext();

  const held = await readTestAction(ctx.api.writer, action.actionID);

  await action.answerHold();

  await runNext();

  const done = await readTestAction(ctx.api.writer, action.actionID);

  expect({
    keys,
    held: { isTapHeld: held.is_tap_held, attempts: held.attempt_count, status: held.status },
    done: { isTapHeld: done.is_tap_held, attempts: done.attempt_count, status: done.status },
  }).toStrictEqual({
    keys: [true, true],
    held: { isTapHeld: 1, attempts: 1, status: 'pending' },
    done: { isTapHeld: 0, attempts: 2, status: 'done' },
  });
});

test('it drops the key of an action whose task paused and resumed before the sweep read it', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();

  await action.openTap();

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'pause' });

  await writeStepCommit(ctx.api.context, action.step, {
    next: 'wait',
    records: [],
    acknowledged: [],
  });

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'resume' });

  await ctx.api.vault.sweepTaps();

  expect(action.readIsHeld()).toBe(false);
});

test('it runs an attempt without the key of an action whose task paused and resumed since the tap', async () => {
  const ctx = await setupTest();
  const action = await ctx.createLockedAction();
  const entry = await ctx.api.vault.readEntryFacts(action.account);

  invariant(entry, 'the entry exists');

  await action.openTap();

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'pause' });

  await writeStepCommit(ctx.api.context, action.step, {
    next: 'wait',
    records: [],
    acknowledged: [],
  });

  await writeTaskControl(ctx.api.context, { taskID: action.step.lease.workID, control: 'resume' });

  const key = await ctx.api.vault.holdTap(action.actionID, () =>
    Promise.resolve(ctx.api.vault.readHeldKey(entry.entryID)),
  );

  expect(key).toBeNull();
});
