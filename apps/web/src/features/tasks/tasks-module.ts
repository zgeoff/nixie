import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { describeTaskFile } from './describe-task-file.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { nameTaskSubject } from './name-task-subject.ts';
import { TasksPage } from './tasks-page.tsx';

export const tasksModule: WebModule<'tasks'> = {
  name: 'tasks',
  nav: [{ label: 'Tasks', to: '/tasks' }],
  needs: ['tasks.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/tasks', component: TasksPage }),
  ],

  // The distribution also watches each feature that a task can wait for.
  watches: [
    { eventKindPrefix: 'tasks.', operations: ['tasks.list'] },

    // a pause and a limit each hold a task, and a skip or a postpone moves its next time
    { eventKindPrefix: 'kernel.held', operations: ['tasks.list'] },
    { eventKindPrefix: 'kernel.released', operations: ['tasks.list'] },

    // a task whose turn was interrupted waits, and works again once a message reaches it
    { eventKindPrefix: 'agent.turn-ended', operations: ['tasks.list'] },
    { eventKindPrefix: 'agent.input', operations: ['tasks.list'] },

    // your message to the conversation also moves the next time of a task that waits for quiet
    { eventKindPrefix: 'threads.delivered', operations: ['tasks.list'] },
  ],
  erasingOperations: ['tasks.forget'],
  sends: [
    buildMessageSend('tasks.post', (message) => ({
      to: message.about?.id ?? '',
      text: message.text,
      zone: message.zone,
    })),
  ],
  describeFile: describeTaskFile,
  describeThread: describeTaskThread,
  subjects: { types: ['tasks.task'], name: nameTaskSubject },
  ruleSubject: 'tasks.task',
};
