import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { nameTaskSubject } from './name-task-subject.ts';
import { TasksPage } from './tasks-page.tsx';

export const tasksModule: WebModule = {
  name: 'tasks',
  nav: [{ label: 'Tasks', to: '/tasks' }],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/tasks', component: TasksPage }),
  ],
  watches: [
    { eventKindPrefix: 'tasks.', operations: ['tasks.list'] },

    // a pause and a limit each hold a task, and a skip or a postpone moves its next time
    { eventKindPrefix: 'kernel.held', operations: ['tasks.list'] },
    { eventKindPrefix: 'kernel.released', operations: ['tasks.list'] },
    { eventKindPrefix: 'time.', operations: ['tasks.list'] },
    { eventKindPrefix: 'conversation.quiet-', operations: ['tasks.list'] },

    // a task whose turn was interrupted waits, and works again as its next turn opens
    { eventKindPrefix: 'agent.turn-ended', operations: ['tasks.list'] },
    { eventKindPrefix: 'agent.input', operations: ['tasks.list'] },
  ],
  erasingOperations: ['tasks.forget'],
  subjects: { types: ['tasks.task'], name: nameTaskSubject },
};
