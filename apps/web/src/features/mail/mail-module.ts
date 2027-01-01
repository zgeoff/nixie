import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { MAIL_SUBJECT_TYPE } from './constants.ts';
import { MailboxPage, MailboxSettingsPage } from './mailbox-page.tsx';
import { nameMailSubject } from './name-mail-subject.ts';

export const mailModule: WebModule<'mail'> = {
  name: 'mail',
  nav: [{ label: 'Mailbox', to: '/mailbox' }],
  settings: { label: 'Mailbox settings', to: '/mailbox-settings' },

  // nixie offers nothing that reads mail until a mailbox is connected
  needs: ['mail.connect'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/mailbox', component: MailboxPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/mailbox-settings',
      component: MailboxSettingsPage,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'mail.',

      // the connected mailbox is what a trigger for mail uses
      operations: ['mail.list', 'mail.read-mailbox', 'threads.list-waits'],
    },

    // a forget erases a mail with no event of its own
    { eventKindPrefix: 'events.erased', subjectPrefixes: ['mail.'], operations: ['mail.list'] },
  ],
  subjects: { types: [MAIL_SUBJECT_TYPE], name: nameMailSubject },
  forgets: (subject) => ({ operation: 'mail.forget', input: { mailID: subject.id } }),
  erasingOperations: ['mail.forget'],
};
