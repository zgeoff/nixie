import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { REMINDER_SUBJECT_TYPE } from './constants.ts';
import { nameReminderSubject } from './name-reminder-subject.ts';
import { RemindersPage } from './reminders-page.tsx';

export const remindersModule: WebModule<'reminders'> = {
  name: 'reminders',
  nav: [{ label: 'Reminders', to: '/reminders' }],
  needs: ['reminders.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/reminders', component: RemindersPage }),
  ],
  watches: [
    { eventKindPrefix: 'reminders.', operations: ['reminders.list'] },

    // a skip, a snooze and a change of your zone each move a next time
    { eventKindPrefix: 'timers.repeat-', operations: ['reminders.list'] },

    // a forget erases a reminder with no event of its own
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['reminders.'],
      operations: ['reminders.list'],
    },
  ],
  subjects: { types: [REMINDER_SUBJECT_TYPE], name: nameReminderSubject },
  forgets: (subject) => ({ operation: 'reminders.forget', input: { reminderID: subject.id } }),
  erasingOperations: ['reminders.forget'],
};
