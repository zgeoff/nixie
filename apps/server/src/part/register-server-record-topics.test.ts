import { expect, test } from 'bun:test';
import { collectModuleRecordTopicMaps } from '@heynixie/api';
import { callRecordTopics } from '@heynixie/calls';
import { codingRecordTopics } from '@heynixie/coding';
import { connectionRecordTopics } from '@heynixie/connections/runtime';
import { computerTakeoverRecordTopics } from '@heynixie/connectors/computer';
import { imagesRecordTopics } from '@heynixie/connectors/image';
import { credentialRecordTopics } from '@heynixie/credentials';
import { devicesRecordTopics } from '@heynixie/devices';
import { headlessRecordTopicMaps } from '@heynixie/headless';
import { getRecordTopics } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { mailRecordTopics } from '@heynixie/mail';
import { mcpRecordTopics } from '@heynixie/mcp';
import { phoneRecordTopics } from '@heynixie/phone';
import { projectRecordTopics } from '@heynixie/projects';
import { sandboxRecordTopics } from '@heynixie/sandbox';
import { spendRecordTopics } from '@heynixie/spend';
import { vaultRecordTopics } from '@heynixie/vault';
import { walletRecordTopics } from '@heynixie/wallet';
import { readDeclaredRecordKinds } from '../test-utils/read-declared-record-kinds';
import { registerServerRecordTopics } from './register-server-record-topics';
import { serverRecordTopics } from './server-record-topics';

async function setupTest() {
  // the spend module names two kinds that the models and sessions modules own, and the headless
  // host registers the kinds of the modules only it runs
  const registered = new Map<string, readonly string[]>(
    [
      ...collectModuleRecordTopicMaps(),
      computerTakeoverRecordTopics,
      imagesRecordTopics,
      callRecordTopics,
      codingRecordTopics,
      devicesRecordTopics,
      mailRecordTopics,
      mcpRecordTopics,
      phoneRecordTopics,
      vaultRecordTopics,
      walletRecordTopics,
      spendRecordTopics,
      connectionRecordTopics,
      projectRecordTopics,
      credentialRecordTopics,
      sandboxRecordTopics,
      serverRecordTopics,
      ...headlessRecordTopicMaps,
    ].flatMap((map) => Object.entries(map)),
  );

  return { declaredKinds: await readDeclaredRecordKinds(), registered };
}

test('it gives every record kind that a module declares an entry, an empty list included', async () => {
  const ctx = await setupTest();

  // the log registers the kinds it owns when its writer starts
  const logKinds = new Set([
    'log_reset',
    'recovery.started',
    'spend.stop_tripped',
    'spend.stop_cleared',
  ]);

  const withoutEntry = ctx.declaredKinds.filter(
    (kind) => !ctx.registered.has(kind) && !logKinds.has(kind) && !kind.startsWith('nixie.'),
  );

  expect(withoutEntry).toStrictEqual([]);
});

test('it marks the tasks topic for every kind that the task list reads', async () => {
  const ctx = await setupTest();

  const listed = [
    ...ctx.registered
      .keys()
      .filter((kind) => kind.startsWith('task.') || kind.startsWith('action.')),
    'owner_message',
    'task_message',
    'timer.fired',
    'trigger.fired',
    'trigger.skipped',
  ];

  expect(
    listed.filter((kind) => ctx.registered.get(kind)?.includes('tasks') !== true),
  ).toStrictEqual([]);
});

test('it marks the tasks topic for every inbox kind', async () => {
  const ctx = await setupTest();

  const inbox = [
    'recovery.notice',
    'policy.action_answered',
    'memory.proposal_rejected',
    'skills.write_rejected',
    'proposals.deferred',
    'proposals.returned',
    'computer.watch_changed',
    'computer.takeover_started',
    'computer.takeover_ended',
    'computer.handover_asked',
    'computer.handover_closed',
  ];

  expect(
    inbox.filter((kind) => ctx.registered.get(kind)?.includes('tasks') !== true),
  ).toStrictEqual([]);
});

test('it marks the approvals topic for each proposal kind and each action kind that ends a waiting call', async () => {
  const ctx = await setupTest();

  const approvals = [
    'proposals.deferred',
    'proposals.returned',
    'proposals.proposer_left',
    'proposals.withdrawn',
    'policy.action_proposed',
    'policy.action_answered',
    'policy.action_lapsed',
    'rules.rule_proposed',
    'rules.mandate_proposed',
    'memory.proposed',
    'skills.write_proposed',
    'prompts.override_proposed',
    'action.held',
    'action.released',
    'action.unknown_answered',
    'action.outcome',
  ];

  expect(
    approvals.filter((kind) => ctx.registered.get(kind)?.includes('approvals') !== true),
  ).toStrictEqual([]);
});

test('it marks the computer topic for each handover kind', async () => {
  const ctx = await setupTest();

  const handovers = [...ctx.registered.keys()].filter((kind) =>
    kind.startsWith('computer.handover_'),
  );

  expect(
    handovers.filter((kind) => ctx.registered.get(kind)?.includes('computer') !== true),
  ).toStrictEqual([]);
});

test('it registers every module on one writer without two owners for a kind', async () => {
  const testLog = await startTestLog();

  expect(() => {
    registerServerRecordTopics(testLog.writer, [
      'computer',
      'voice',
      'devices',
      'images',
      'mcp',
      'coding',
      'mail',
      'spend',
    ]);
  }).not.toThrow();
});

test('it registers the computer topics when the computer is on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer']);

  expect(getRecordTopics(testLog.writer, 'computer.handover_asked')).toStrictEqual([
    'computer',
    'tasks',
  ]);
});

test('it leaves the computer topics out when the computer is off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, []);

  expect(getRecordTopics(testLog.writer, 'computer.handover_asked')).toStrictEqual([]);
});

test('it registers the call topics when voice is on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['voice']);

  expect(getRecordTopics(testLog.writer, 'call.started')).toStrictEqual(['tasks', 'calls']);
});

test('it leaves the call topics out when voice is off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'devices']);

  expect(getRecordTopics(testLog.writer, 'call.started')).toStrictEqual([]);
});

test('it registers the device topics when devices are on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['devices']);

  expect(getRecordTopics(testLog.writer, 'device.status_changed')).toStrictEqual(['tasks']);
});

test('it leaves the device topics out when devices are off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'voice']);

  expect(getRecordTopics(testLog.writer, 'device.status_changed')).toStrictEqual([]);
});

test('it registers the image topics when images are on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['images']);

  expect(getRecordTopics(testLog.writer, 'image.pinned')).toStrictEqual(['images']);
});

test('it leaves the image topics out when images are off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'voice']);

  expect(getRecordTopics(testLog.writer, 'image.pinned')).toStrictEqual([]);
});

test('it registers the coding topics when coding is on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['coding']);

  expect(getRecordTopics(testLog.writer, 'coding.session_bound')).not.toStrictEqual([]);
});

test('it leaves the coding topics out when coding is off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'voice']);

  expect(getRecordTopics(testLog.writer, 'coding.session_bound')).toStrictEqual([]);
});

test('it registers the spend topics when spend is on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['spend']);

  expect(getRecordTopics(testLog.writer, 'spend.limit_raised')).toStrictEqual(['spend']);
});

test('it leaves the spend topics out when spend is off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'voice']);

  expect(getRecordTopics(testLog.writer, 'spend.limit_raised')).toStrictEqual([]);
});

test('it marks the tasks topic for the wait notice when spend is on', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['spend']);

  expect(getRecordTopics(testLog.writer, 'spend.wait_notice')).toStrictEqual(['tasks']);
});

test('it leaves the wait notice topics out when spend is off', async () => {
  const testLog = await startTestLog();

  registerServerRecordTopics(testLog.writer, ['computer', 'voice']);

  expect(getRecordTopics(testLog.writer, 'spend.wait_notice')).toStrictEqual([]);
});
