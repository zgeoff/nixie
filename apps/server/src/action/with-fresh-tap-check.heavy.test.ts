import { expect, onTestFinished, test } from 'bun:test';
import { claimAction, runActionAttempt } from '@heynixie/actions';
import type { ActionAttemptOptions } from '@heynixie/actions';
import { createTestStep, queueTestAction, readTestAction } from '@heynixie/actions/test-utils';
import { createDeviceSession, seedPasskey } from '@heynixie/api/test-utils';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { withWriteTransaction } from '@heynixie/log/records';
import { freshTapChecks } from '@heynixie/proposals';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import { startTestVault } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { dropFreshTaps } from './drop-fresh-taps';
import { withFreshTapCheck } from './with-fresh-tap-check';

// No sweep runs here, so a key that a pause barred stays in the vault's memory until a reader of it
// checks the action, as it does when a task resumes before the sweep that its commits start.
async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestVault();

  freshTapChecks.add('vault', api.vault.freshTap);

  onTestFinished(() => {
    freshTapChecks.clear();
  });

  const runs: string[] = [];

  const connector: ActionConnector = {
    run: (call) =>
      api.vault.holdTap(call.actionID, () => {
        runs.push(call.actionID);

        return Promise.resolve({ kind: 'success', result: {} });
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

  return {
    api,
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
    },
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
