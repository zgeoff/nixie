import type { APIContext } from '@heynixie/api';
import { buildReminderTools, readArmedReminders, remindersProjections } from '@heynixie/reminders';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { buildFeature } from '../feature/build-feature';
import type { ReminderRuntime } from '../types';
import { readRemindersOffAt } from './read-reminders-off-at';
import { runServerReminderMoves } from './run-server-reminder-moves';

export const reminderFeature = buildFeature(
  {
    id: 'reminders',
    isEnabled: (config) => config.reminders !== null,
    history: { projections: remindersProjections, readExtraArmed: readArmedReminders },
    install: [
      {
        name: 'reminder_moves',
        beforeTriggers: true,
        needs: ['server_parts', 'definitions_seed', 'conversation_task'],
        start: (reader) => runServerReminderMoves(reader.get('server_parts')),
      },
    ],
    start: startReminders,
    contribute: (reminders) => ({
      buildTools: (relatedMemory) => ({
        group: 'definitions',
        ...reminders.buildTools(relatedMemory),
      }),
      makeReadOffAt: reminders.makeReadOffAt,
    }),
  },
  {
    needs: ['inputs', 'context'],
    buildDependencies: (get) => [get('inputs').options.config.reminders, get('context').apiContext],
  },
);

function startReminders(
  config: DeploymentConfig['reminders'],
  context: Pick<APIContext, 'log' | 'definitions' | 'readZone'>,
): Promise<ReminderRuntime> {
  invariant(config !== null, 'the reminder part starts only when reminders are on');

  return Promise.resolve({
    buildTools: (relatedMemory) =>
      buildReminderTools({
        log: context.log,
        definitions: context.definitions,
        readZone: context.readZone,
        minGapMinutes: config.min_gap_minutes,
        relatedMemory,
      }),
    makeReadOffAt: (startedAtMs) => (dueMs) =>
      readRemindersOffAt(context.log.writer, dueMs, startedAtMs),
  });
}
