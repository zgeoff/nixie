import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, redirect, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { TASK_READS, TASK_SUBJECT_TYPE, THREAD_READS } from './constants.ts';
import { describeTaskFile } from './describe-task-file.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { EndedRunsPage } from './ended-runs-page.tsx';
import { nameTaskSubject } from './name-task-subject.ts';
import { readTasksSearch } from './read-tasks-search.ts';
import { RestoredTasks } from './restored-tasks.tsx';
import { TaskPage } from './task-page.tsx';
import { TasksPage } from './tasks-page.tsx';
import { useTaskNotes } from './use-task-notes.tsx';

// The distribution also watches each feature that a task can wait for.
const WATCHES: NonNullable<WebModule<'tasks'>['watches']> = [
  {
    eventKindPrefix: 'tasks.',
    operations: [...TASK_READS, ...THREAD_READS, 'tasks.read-wake-limit'],
  },

  // a pause holds a task, and a skip or a postpone moves its next time
  { eventKindPrefix: 'kernel.held', operations: TASK_READS },
  { eventKindPrefix: 'kernel.released', operations: TASK_READS },

  // a resume of one task lets it through the pause of the rest
  { eventKindPrefix: 'kernel.let-through', operations: TASK_READS },
  { eventKindPrefix: 'kernel.question-', operations: TASK_READS },

  // a task's turn begins, uses tools and ends
  { eventKindPrefix: 'agent.', batch: true, operations: [...TASK_READS, ...THREAD_READS] },

  // your message to the conversation also moves the next time of a task that waits for quiet
  { eventKindPrefix: 'threads.', batch: true, operations: [...TASK_READS, ...THREAD_READS] },

  { eventKindPrefix: 'events.erased', subjectPrefixes: ['tasks.'], operations: TASK_READS },
  {
    eventKindPrefix: 'events.erased',
    subjectPrefixes: ['threads.message'],
    operations: ['threads.read'],
  },
  {
    eventKindPrefix: 'events.erased',
    subjectPrefixes: ['agent.thread'],
    operations: ['agent.turns'],
  },
];

export const tasksModule: WebModule<'tasks'> = {
  name: 'tasks',
  nav: [{ label: 'Tasks', to: '/tasks' }],
  needs: ['tasks.list'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/tasks',
      validateSearch: readTasksSearch,

      // the router keeps a filter that the page doesn't know, so this takes it out of the address
      beforeLoad: (options) => {
        const search: Record<string, unknown> = options.location.search;

        if (search['state'] !== readTasksSearch(search).state) {
          redirect({ to: '/tasks', search: {}, replace: true, throw: true });
        }
      },
      component: TasksRoute,
    }),
    createRoute({ getParentRoute: () => root, path: '/tasks/ended', component: EndedRunsPage }),
    createRoute({ getParentRoute: () => root, path: '/tasks/$taskID', component: TaskRoute }),
  ],
  watches: WATCHES,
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
  subjects: { types: [TASK_SUBJECT_TYPE], name: nameTaskSubject },
  ruleSubject: TASK_SUBJECT_TYPE,
  forgets: (subject) => ({ operation: 'tasks.forget', input: { taskID: subject.id } }),
  useTimelineNotes: useTaskNotes,
  Notice: RestoredTasks,
};

function TasksRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readTasksSearch(useSearch({ strict: false }));

  return (
    <TasksPage
      onState={(state) => {
        void navigate({ to: '/tasks', search: state === undefined ? {} : { state } });
      }}
      state={search.state}
    />
  );
}

function TaskRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const taskID = params['taskID'];
  const search: Record<string, unknown> = useSearch({ strict: false });
  const thread = search['thread'];

  invariant(taskID !== undefined, 'the task route names a task');

  return (
    <TaskPage key={taskID} taskID={taskID} threadID={typeof thread === 'string' ? thread : null} />
  );
}
