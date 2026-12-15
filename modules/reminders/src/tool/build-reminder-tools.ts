import type { RemindersContext } from '../types';
import { buildReminderCancelTool } from './build-reminder-cancel-tool';
import { buildReminderSetTool } from './build-reminder-set-tool';
import { buildReminderSkipTool } from './build-reminder-skip-tool';
import { buildReminderSnoozeTool } from './build-reminder-snooze-tool';
import { buildReminderUpdateTool } from './build-reminder-update-tool';
import { buildRemindersListTool } from './build-reminders-list-tool';

export function buildReminderTools(context: RemindersContext) {
  return {
    conversationOnly: [
      buildReminderSetTool(context),
      buildReminderUpdateTool(context),
      buildReminderCancelTool(context),
      buildReminderSnoozeTool(context),
      buildReminderSkipTool(context),
    ],
    availableToTasks: [buildRemindersListTool(context)],
  } as const;
}
