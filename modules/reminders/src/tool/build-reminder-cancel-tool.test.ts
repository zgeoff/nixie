import { expect, test } from 'bun:test';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { readTestTriggerRows } from '@heynixie/triggers/test-utils';
import { readReminderList } from '../reminder/read-reminder-list';
import { buildReminderToolCall, startTestReminders } from '../test-utils';
import { buildReminderCancelTool } from './build-reminder-cancel-tool';
import { buildReminderSetTool } from './build-reminder-set-tool';

async function setupTest() {
  const ctx = await startTestReminders();

  const set = buildReminderSetTool(ctx.reminders);
  const cancel = buildReminderCancelTool(ctx.reminders);

  return {
    ...ctx,
    runSet: (input: object) =>
      set.run(buildReminderToolCall('reminder.set', input), buildMockToolContext()),
    runCancel: (input: object) =>
      cancel.run(buildReminderToolCall('reminder.cancel', input), buildMockToolContext()),
    readListed: () =>
      readReminderList(ctx.writer.db, { now: ctx.clock.now(), readZone: ctx.reminders.readZone }),
  };
}

test('#reminder.cancel is allowed under the starter rules with no approval', async () => {
  const ctx = await setupTest();

  const tool = buildReminderCancelTool(ctx.reminders);
  const decide = readStarterDecisionPoint(() => tool.declaration);

  const decided = await decide(
    buildPolicyCall({
      tool: 'reminder.cancel',
      toolList: ['reminder.cancel'],
      context: 'conversation',
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow' });
});

test('#reminder.cancel cancels a reminder, and refuses a second cancel', async () => {
  const ctx = await setupTest();

  const set = await ctx.runSet({
    name: 'Tomatoes',
    note: 'Water the tomatoes.',
    trigger: { at: '2027-03-10T08:00:00Z' },
  });

  const reminder = set.status === 'ok' ? (set.result['reminder'] ?? null) : null;

  const results = await Promise.all([ctx.runCancel({ reminder }), ctx.runCancel({ reminder })]);
  const listed = await ctx.readListed();

  expect(results).toContainEqual({ status: 'ok', result: { reminder } });

  expect(results).toContainEqual({
    status: 'ok',
    refusalCode: 'NOT_ACTIVE',
    result: {
      refused: {
        code: 'NOT_ACTIVE',
        sentence: 'That reminder was cancelled, so it cannot change.',
      },
    },
  });

  expect(listed).toStrictEqual([]);
});

test('#reminder.cancel explains that a one-time reminder already fired', async () => {
  const ctx = await setupTest();

  const at = '2027-04-16T07:00:00.000Z';

  const set = await ctx.runSet({ name: 'Clay', note: 'Check the kiln.', trigger: { at } });

  const reminder = set.status === 'ok' ? set.result['reminder'] : null;

  const rows = await readTestTriggerRows(ctx);

  const [trigger] = rows.definitions;

  await ctx.fire({
    triggerID: trigger?.definition_id ?? '',
    hash: trigger?.definition_hash ?? '',
    kind: 'at',
    scheduledFor: at,
  });

  const result = await ctx.runCancel({ reminder });

  expect(result).toMatchObject({
    status: 'ok',
    result: {
      refused: {
        code: 'NOT_ACTIVE',
        sentence: 'That one-time reminder already fired, so it cannot change.',
      },
    },
  });
});

test('#reminder.cancel tells the caller where to find a missing ID', async () => {
  const ctx = await setupTest();
  const result = await ctx.runCancel({ reminder: 'lostcard' });

  expect(result).toMatchObject({
    status: 'ok',
    result: {
      refused: {
        code: 'UNKNOWN_REMINDER',
        sentence: 'No reminder has the ID lostcard. Call reminder.list to see the IDs.',
      },
    },
  });
});
