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
    { eventKindPrefix: 'kernel.released', operations: ['kernel.status'] },
  ],
  subjects: { types: ['tasks.task'], name: nameTaskSubject },
};
