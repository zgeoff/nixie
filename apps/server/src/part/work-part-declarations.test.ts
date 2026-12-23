import { expect, test } from 'bun:test';
import { computerOwner } from '@heynixie/connectors/computer';
import { buildSandboxSpec, sandboxSizes } from '@heynixie/sandbox';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { readStoppedProposal } from '../test-utils';
import { createTestClient } from '../test-utils/create-test-client';
import type { HeldTasks } from '../test-utils/seed-held-tasks';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  return {
    startOpenTakeover: () =>
      startInProcessNixie({
        features: ['computer'],
        beforeStart: async (_files, seed) => {
          await seed.openTakeover();
        },
      }),

    startRuleStartCheck: async (extraConfig: readonly string[]) => {
      const nixie = await startInProcessNixie({
        hasStarterRules: false,
        extraConfig,
        beforeStart: (_files, seed) => seed.uncheckedRuleApprovals(),
      });

      await nixie.waitForLogEvent('ready');

      return {
        nixie,

        // the rule that the start check proposed, read once nixie has stopped
        stopAndReadProposedRule: async () => {
          nixie.signalStop();

          const exit = await nixie.waitForExit();

          const proposed = exit.records.find(
            (record) =>
              record.kind === 'proposals.proposed' && record.payload['family'] === 'rule_change',
          );

          invariant(proposed, 'the start check proposed a rule');

          const proposalID = proposed.payload['proposalID'];

          invariant(typeof proposalID === 'string', 'the proposed record names its proposal');

          return readStoppedProposal(nixie, proposalID);
        },
      };
    },
  };
}

test('it moves the computer to a new image once nixie starts, before any use of it', async () => {
  const nixie = await startInProcessNixie({ features: ['computer'] });

  await nixie.waitForLogEvent('ready');

  const old = await nixie.guest.adapter.create(
    buildSandboxSpec({
      kind: 'computer',
      image: 'computer-old',
      owner: computerOwner,
      limits: sandboxSizes.computer,
    }),
  );

  nixie.signalStop();

  await nixie.waitForExit();

  const again = nixie.startAgain();

  const started = await again.waitForLogEvent('computer.move_started');

  expect([old.spec.image, started['sandboxes']]).toStrictEqual(['computer-old', 1]);
});

test('it logs a skill export that fails at the error level', async () => {
  // nothing listens on the discard port, so the export's first request fails
  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export: { repository: harbour/definitions, api_url: "https://127.0.0.1:9" }',
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const clients = await createTestClient(nixie);

  nixie.guest.addReplies(
    {
      toolUse: {
        name: 'skill.write',
        input: {
          name: 'tide-tables',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
            },
          ],
        },
      },
    },
    { text: 'Proposed.' },
  );

  await sendClientMessage(
    clients.client,
    { text: 'Write a skill for reading tide tables.' },
    'Proposed.',
  );

  const failed = await nixie.waitForLogEvent('definitions.export_failed');

  expect(failed).toMatchObject({ level: 'error' });
});

test('it runs a held started task at server start, and leaves a held task that the user paused paused', async () => {
  const seeded = Promise.withResolvers<HeldTasks>();

  const nixie = await startInProcessNixie({
    roleModelURLs: { task: 'http://127.0.0.1:4040' },
    beforeStart: async (_files, seed) => {
      const held = await seed.heldTasks();

      seeded.resolve(held);
    },
  });

  const held = await seeded.promise;
  const revived = await nixie.waitForLogEvent('tasks.held_revived');

  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.owner === held.heldID),
  );

  const paused = nixie.guest.received.filter((received) => received.owner === held.pausedID);

  expect(revived['tasks']).toBe(1);
  expect(paused).toStrictEqual([]);
});

test('it claims no call task at server start while the config has no voice section', async () => {
  const seeded = Promise.withResolvers<{ readonly held: HeldTasks; readonly callTaskID: string }>();

  const nixie = await startInProcessNixie({
    roleModelURLs: { task: 'http://127.0.0.1:4040' },
    beforeStart: async (_files, seed) => {
      const callTaskID = await seed.callTask();
      const held = await seed.heldTasks();

      seeded.resolve({ held, callTaskID });
    },
  });

  const tasks = await seeded.promise;

  // the held task is claimed by a pool that runs beside the one that would claim the call task
  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.owner === tasks.held.heldID),
  );

  nixie.signalStop();

  const exited = await nixie.waitForExit();

  expect(
    exited.records.filter(
      (record) => record.thread === tasks.callTaskID && record.kind !== 'task.created',
    ),
  ).toStrictEqual([]);
});

test('it writes the restart end of a hold that was open when nixie stopped, as the server starts', async () => {
  const base = setupTest();

  const nixie = await base.startOpenTakeover();

  await nixie.waitForLogEvent('ready');

  nixie.signalStop();

  const exit = await nixie.waitForExit();

  expect(
    exit.records
      .filter((record) => record.kind.startsWith('computer.takeover_'))
      .map((record) => [record.kind, record.payload['by']]),
  ).toStrictEqual([
    ['computer.takeover_started', undefined],
    ['computer.takeover_ended', 'restart'],
  ]);
});

test('it lapses a rule that the start check proposes after the days the config sets', async () => {
  const base = setupTest();

  const ctx = await base.startRuleStartCheck(['approvals:', '  lapse_days:', '    rule_change: 9']);
  const row = await ctx.stopAndReadProposedRule();

  const nineDaysMs = 9 * 24 * 60 * 60 * 1000;
  const createdAt = row?.createdAt ?? 0;

  expect(row?.lapsesAt).toBeWithin(createdAt + nineDaysMs - 1000, createdAt + nineDaysMs + 1000);
});
