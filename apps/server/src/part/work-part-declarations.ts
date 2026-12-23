import {
  buildProposalCoreDeps,
  createFirstEnrolmentCode,
  runProposalStartChecks,
} from '@heynixie/api';
import { buildCodingSource, startCodingSweep } from '@heynixie/coding';
import { atcAdapterID } from '@heynixie/coding-atc';
import {
  endTakeoverCutByRestart,
  makeTakeoverRecords,
  resumeOpenHandover,
} from '@heynixie/connectors/computer';
import { checkPromptProposal, startMandateTimer } from '@heynixie/definitions';
import { buildGmailArrivalSource, collectGmailConnections, gmailSourceID } from '@heynixie/google';
import { toErrorFields } from '@heynixie/logger';
import { buildMailSource } from '@heynixie/mail';
import { startSpendWatcher } from '@heynixie/spend';
import { callRunner, conversationRunner, sandboxRunner } from '@heynixie/tasks/runner';
import type { RunStep } from '@heynixie/tasks/task';
import { createConversationTask, reviveHeldTasks } from '@heynixie/tasks/task';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { startTriggerSources } from '@heynixie/triggers/source';
import { startWakeFlush } from '@heynixie/triggers/wake';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { findConversationClockMs } from '../conversation/find-conversation-clock-ms';
import { runDefinitionsSeed } from '../definition/run-definitions-seed';
import { startDefinitionsExports } from '../definition/start-definitions-exports';
import { buildServerMailContext } from '../mail/build-server-mail-context';
import { makePlaceSeed } from '../place/make-place-seed';
import { queueCheckRunner } from '../queue/queue-check-runner';
import { startQueueCheckTask } from '../queue/start-queue-check-task';
import { readRemindersOffAt } from '../reminder/read-reminders-off-at';
import { runServerReminderMoves } from '../reminder/run-server-reminder-moves';
import { buildLoopSettings } from '../sandbox/build-loop-settings';
import { runInForceSeedAndWake } from '../seed/run-in-force-seed-and-wake';
import { startSeedPoll } from '../seed/start-seed-poll';
import { getHeartbeatPath } from '../server/get-heartbeat-path';
import { makeReadLastMessageAt } from '../server/make-read-last-message-at';
import { makeReadZone } from '../server/make-read-zone';
import { readHeartbeat } from '../server/read-heartbeat';
import { startHeartbeat } from '../server/start-heartbeat';
import { startServerBackups } from '../server/start-server-backups';
import { runUnknownTaskStep } from '../task/run-unknown-task-step';
import { startSandboxTaskRunner } from '../task/start-sandbox-task-runner';
import { registerCredentialOperations } from '../test-utils/register-credential-operations';
import { runTestTaskStep } from '../test-utils/run-test-task-step';
import { buildTriggerCore } from '../triggers/build-trigger-core';
import type { AnyPartDeclaration } from '../types';
import { writeStartRecord } from '../utils/write-start-record';
import { startVaultPendingSweep } from '../vault/start-vault-pending-sweep';
import { startVaultTapSweep } from '../vault/start-vault-tap-sweep';
import { makeRetriedStart } from './make-retried-start';
import { registerHarnessOperations } from './register-harness-operations';
import type { ServerPartValues } from './server-part-values';
import { startProposalSweeps } from './start-proposal-sweeps';
import { startRunners } from './start-runners';
import { warnUpgradedRules } from './warn-upgraded-rules';
import { warnWithoutOwnerRules } from './warn-without-owner-rules';

export const workPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    name: 'definitions_seed',
    needs: ['server_parts', 'conversation_imp'],
    start: (reader) => runDefinitionsSeed(reader.get('server_parts')),
  },
  {
    name: 'start_record',
    needs: ['server_parts', 'definitions_seed', 'memory'],
    start: makeRetriedStart('start_record', async (parts, reader) => {
      const lastAliveAtMs = await readHeartbeat(getHeartbeatPath(parts.config.server.dataDir));

      await writeStartRecord(
        parts.context,
        {
          tools: parts.tools.definitions.map((definition) => definition.name),
          remindersOff: parts.config.reminders === null,
          personaVersion: parts.inForce.read()?.personaVersion ?? null,
        },
        undefined,
        {
          processStartedAtMs: Math.round(parts.context.clock.now() - process.uptime() * 1000),
          lastAliveAtMs,
          thresholdMs: parts.config.server.outageNoticeMinutes * 60_000,
        },
      );

      await warnWithoutOwnerRules(parts);
      await warnUpgradedRules(parts, reader.get('memory'));
    }),
  },
  {
    // Writes the group that a deployment with a vault starts with. A record needs the definitions
    // snapshot, which the seed makes.
    name: 'vault_default_group',
    feature: 'vault',
    needs: ['vault', 'definitions_seed'],
    start: (reader) => reader.get('vault').service.writeDefaultGroup(),
  },
  {
    // Writes a notice record for each pending entry that waited past `pending_notice_after`, once
    // at the start and then every hour. It starts after the push notifier, which follows only the
    // records written after it started, so the first sweep's notices reach it.
    name: 'vault_pending_sweep',
    feature: 'vault',
    needs: ['server_parts', 'vault', 'vault_default_group', 'push_notices'],
    start: (reader) => startVaultPendingSweep(reader.get('server_parts'), reader.get('vault')),
  },
  {
    // Drops the key that a tap holds for an action that no longer waits for its attempt.
    name: 'vault_tap_sweep',
    feature: 'vault',
    needs: ['server_parts', 'vault'],
    start: (reader) => startVaultTapSweep(reader.get('server_parts'), reader.get('vault')),
  },
  {
    name: 'heartbeat',
    needs: ['server_parts', 'start_record'],
    start: async (reader) => {
      const parts = reader.get('server_parts');

      const heartbeat = startHeartbeat({
        path: getHeartbeatPath(parts.config.server.dataDir),
        clock: parts.context.clock,
        intervalMs: 30_000,
        onError: (error) => {
          parts.log('server.heartbeat_failed', toErrorFields(error));
        },
      });

      await parts.cleanup.defer(() => heartbeat.stop());
    },
  },
  {
    // A hold lives in memory, so one that was open when nixie stopped ends now, and an ask that was
    // open opens again with the time it had left. Their records need the definitions that the seed
    // puts in place, which the computer part starts before.
    name: 'takeover_restart',
    feature: 'computer',
    needs: ['server_parts', 'definitions_seed', 'computer'],
    start: async (reader) => {
      const parts = reader.get('server_parts');

      await resumeOpenHandover(parts.context.log, reader.get('computer').handover);

      if (reader.get('computer').takeover.isHeld()) {
        return;
      }

      await endTakeoverCutByRestart(
        parts.context.log,
        makeTakeoverRecords({
          log: parts.context.log,
          definitions: parts.context.definitions,
        }),
      );
    },
  },
  {
    // A deploy that changes the computer's image replaces its disk, which starts here so the first
    // use does not wait for the copy. The server never waits for it.
    name: 'computer_move',
    feature: 'computer',
    needs: ['add_images', 'computer'],
    start: (reader) => {
      ignoreRejection(
        reader.get('computer').startMove(),
        'a move that fails is logged where it runs',
      );

      return Promise.resolve();
    },
  },
  {
    name: 'reminder_moves',
    needs: ['server_parts', 'definitions_seed', 'conversation_task'],
    start: (reader) => runServerReminderMoves(reader.get('server_parts')),
  },
  {
    name: 'conversation_task',
    needs: ['server_parts', 'start_record'],
    start: async (reader) => {
      const parts = reader.get('server_parts');

      await createConversationTask(parts.context);

      const revived = await reviveHeldTasks(parts.context);

      if (revived > 0) {
        parts.log('tasks.held_revived', { tasks: revived });
      }
    },
  },
  {
    name: 'trigger_sources',
    needs: ['server_parts', 'context', 'conversation_task', 'reminder_moves'],
    uses: ['phone'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const writer = parts.context.log.writer;
      const conversationClockMs = findConversationClockMs(parts.config);
      const startedAtMs = parts.context.clock.now();

      const scheduleSource = buildScheduleSource({
        readConversationOffAt:
          parts.config.reminders === null
            ? null
            : (dueMs) => readRemindersOffAt(writer, dueMs, startedAtMs),
        ...(conversationClockMs === undefined ? {} : { conversationClockMs }),
        db: writer.db,
        clock: parts.context.clock,
        readZone: makeReadZone(writer, writer.db, parts.config.time.default_zone),
        readLastMessageAt: makeReadLastMessageAt(writer),
      });

      const coding = reader.get('context').coding;
      const phone = reader.find('phone') ?? null;
      const core = buildTriggerCore(parts);

      const sources = await startTriggerSources(
        [
          scheduleSource,
          ...(coding === null ? [] : [buildCodingSource(coding.context, coding.adapter)]),
          ...(phone === null ? [] : [phone.source]),
        ],
        core,
      );

      await parts.cleanup.defer(() => sources.stop());

      // the held matches of a wake rule wake their target here, once a rule's window is over
      const flush = startWakeFlush(core, {
        liveSources: parts.config.google === undefined ? [] : [gmailSourceID],
      });

      await parts.cleanup.defer(() => flush.stop());
    },
  },
  {
    // Reads the assistant's own mailbox, and wakes the model when mail arrives.
    name: 'mail_source',
    feature: 'mail',
    needs: ['server_parts', 'context', 'conversation_task', 'reminder_moves'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const mail = reader.get('context').mail;
      const mailContext = buildServerMailContext(mail, parts.context, parts.log);

      invariant(
        mail !== null && mailContext !== null,
        'the mail source starts only with a mail section',
      );

      const sources = await startTriggerSources(
        [buildMailSource(mailContext, mail.host)],
        buildTriggerCore(parts),
      );

      await parts.cleanup.defer(() => sources.stop());
    },
  },
  {
    // Polls each live Google connection for new mail, and wakes the model when some arrives.
    name: 'gmail_source',
    feature: 'google',
    needs: ['server_parts', 'conversation_task', 'reminder_moves', 'connections', 'google_tools'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const connections = reader.get('connections');
      const google = parts.config.google;

      invariant(google !== undefined, 'the gmail source starts only with a google section');

      const gmailSource = buildGmailArrivalSource({
        clock: parts.context.clock,
        hosts: reader.get('google_tools').hosts,
        logEvent: parts.log,
        pollIntervalMs: google.gmail.poll_interval,
        db: parts.context.log.writer.db,
        listConnections: async () => {
          const states = await connections.readStates();

          return collectGmailConnections(states);
        },
        readContext: (connectionID) => connections.readContext(connectionID),
      });

      const sources = await startTriggerSources([gmailSource], buildTriggerCore(parts));

      await parts.cleanup.defer(() => sources.stop());
    },
  },
  {
    name: 'sandbox_runner',
    needs: ['inputs', 'server_parts', 'add_images', 'held_credentials'],
    uses: ['memory', 'calls', 'connections'],
    start: makeRetriedStart('sandbox_runner', (parts, reader) =>
      startSandboxTaskRunner(parts, {
        memory: () => reader.get('memory'),
        calls: reader.find('calls'),
        connections: reader.find('connections') ?? null,
        loop: buildLoopSettings(parts.config, reader.get('inputs').options.harness),
      }),
    ),
  },
  {
    name: 'runners',
    needs: [
      'inputs',
      'context',
      'server_parts',
      'conversation_task',
      'conversation_imp',
      'sandbox_runner',
      'erasure_catch_up',
      'turn_input_work',
    ],
    uses: ['mcp', 'calls'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const harness = reader.get('inputs').options.harness;

      // A task that a crash test creates runs the test step, so its scenario needs no model.
      const otherStep: RunStep =
        NIXIE_TEST_BUILD && harness !== undefined
          ? (input) => Promise.resolve(runTestTaskStep(parts.context.clock, input))
          : runUnknownTaskStep;

      const checkStep = await startQueueCheckTask(parts);

      const coding = reader.get('context').coding;

      const runStep = parts.context.runners.bindSteps(
        parts.context,
        [
          { definition: conversationRunner, runStep: reader.get('conversation_imp').runStep },
          { definition: sandboxRunner, runStep: reader.get('sandbox_runner').runStep },
          ...(reader.find('calls') === null
            ? []
            : [{ definition: callRunner, runStep: reader.get('sandbox_runner').runCallStep }]),
          { definition: queueCheckRunner, runStep: checkStep },
          ...(coding === null
            ? []
            : [{ definition: coding.runner.definition, runStep: coding.runner.runStep }]),
        ],
        otherStep,
      );

      await startRunners(parts, runStep, {
        readMcp: () => reader.find('mcp'),
        stopCleanups: () => {
          reader.get('conversation_imp').stopCleanups();
          reader.get('sandbox_runner').stopCleanups();
        },
        hasCalls: reader.find('calls') !== null,
        unclaimedRunners: coding === null ? [atcAdapterID] : [],
      });

      parts.state.update({ areRunnersStarted: true });
    },
  },
  {
    // A stopped, closed or failed coding task that still binds its session lets go of it here, as
    // after a crash or a failed stop.
    name: 'coding_sweep',
    feature: 'coding',
    needs: ['server_parts', 'context', 'runners'],
    start: async (reader) => {
      const coding = reader.get('context').coding;

      if (coding === null) {
        return;
      }

      const sweep = startCodingSweep(coding.context, coding.adapter);

      await reader.get('server_parts').cleanup.defer(() => sweep.stop());
    },
  },
  {
    name: 'seed_poll',
    needs: ['server_parts', 'definitions_seed', 'runners'],
    start: (reader) =>
      startSeedPoll(reader.get('server_parts'), {
        isRefusedAtStart: reader.get('definitions_seed').status === 'refused',
      }),
  },
  {
    name: 'spend_watcher',
    feature: 'spend',
    needs: ['server_parts', 'start_record'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const spend = parts.spendContext;

      invariant(spend !== null, 'the spend watcher starts only with a spendStop section');

      const watcher = startSpendWatcher({
        context: spend,
        log: parts.log,
        signal: parts.cleanup.signal,
        isStartUnreachable: parts.isSpendUnanswered,
      });

      await parts.cleanup.defer(() => watcher.stop());
    },
  },
  {
    name: 'proposal_sweeps',
    needs: ['server_parts', 'start_record', 'context'],
    uses: ['memory', 'definitions_exports'],
    start: async (reader) => {
      const parts = reader.get('server_parts');
      const apiContext = reader.get('context').apiContext;

      const runInForceSeed = () =>
        runInForceSeedAndWake(reader.find('server_parts'), reader.find('definitions_exports'));

      const onError = (error: unknown) => {
        parts.log('proposals.sweep_failed', toErrorFields(error));
      };

      const started = await runProposalStartChecks(apiContext, runInForceSeed);

      const rules = started.rules;
      const timer = startMandateTimer({ context: rules, clock: parts.context.clock, onError });

      const sweeps = startProposalSweeps({
        deps: buildProposalCoreDeps(apiContext, {
          readMemory: () => reader.find('memory'),
          findPrompts: () => ({
            readInForce: () => parts.inForce.read(),
            checkProposal: checkPromptProposal,
          }),
          runInForceSeed,
        }),
        clock: parts.context.clock,
        onError,
      });

      await parts.cleanup.defer(() => timer.stop());
      await parts.cleanup.defer(() => sweeps.stop());
    },
  },
  {
    name: 'definitions_exports',
    needs: ['inputs', 'server_parts', 'start_record'],
    start: (reader) => {
      const parts = reader.get('server_parts');

      return startDefinitionsExports({
        log: parts.context.log,
        tasks: parts.tasks,
        settings: reader.get('inputs').options.definitionsExport,
        cleanup: parts.cleanup,
        logEvent: parts.log,
      });
    },
  },
  {
    name: 'backups',
    needs: ['server_parts', 'start_record'],
    start: (reader) => startServerBackups(reader.get('server_parts')),
  },
  {
    name: 'ready',
    needs: [
      'inputs',
      'context',
      'server_parts',
      'seed_poll',
      'notebook',
      'erasure',
      'tool_endpoint',
    ],
    uses: [
      'takeover_restart',
      'connections',
      'gmail_source',
      'calls',
      'phone',
      'vault',
      'vault_default_group',
      'vault_pending_sweep',
      'vault_tap_sweep',
    ],
    start: async (reader) => {
      const parts = reader.get('server_parts');

      const issued = await createFirstEnrolmentCode(parts.apiContext);

      if (issued !== null) {
        parts.log('enrolment_code.issued', {
          code: issued.code,
          expiresAt: issued.expiresAt.toISOString(),
        });
      }

      parts.log('ready');

      const harness = reader.get('inputs').options.harness;

      if (NIXIE_TEST_BUILD && harness !== undefined) {
        registerHarnessOperations(harness.link, parts.context, {
          calls: reader.find('calls')?.context,
          mail: reader.get('context').mail?.memory ?? null,
          phone: reader.find('phone')?.fake ?? null,
          vault: reader.find('vault')?.service ?? null,
          notebook: reader.get('notebook'),
          apiContext: parts.apiContext,
          runInForceSeed: () => runInForceSeedAndWake(parts, null),
          runInForce: makePlaceSeed(parts, null),
          readToolNames: reader.get('tool_endpoint').readToolNames,
          loopGuest: harness.loopGuest,
        });

        registerCredentialOperations(harness.link, parts.context, reader.get('erasure'));

        harness.link.sendReady();
      }
    },
  },
];
