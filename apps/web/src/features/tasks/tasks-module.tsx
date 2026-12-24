import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { LiveWatch, WebModule } from '../../system/modules/types.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { TASK_READS, TASK_SUBJECT_TYPE, THREAD_READS } from './constants.ts';
import { describeTaskFile } from './describe-task-file.ts';
import { describeTaskForget } from './describe-task-forget.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { EndedRunsPage } from './ended-runs-page.tsx';
import { nameTaskSubject } from './name-task-subject.ts';
import { RestoredTasks } from './restored-tasks.tsx';
import { TaskPage } from './task-page.tsx';
import { TasksPage } from './tasks-page.tsx';
import { useTaskNotices } from './use-task-notices.tsx';

const WATCHES: readonly LiveWatch[] = [
  {
    eventKindPrefix: 'tasks.',
    operations: [...TASK_READS, ...THREAD_READS, 'tasks.limits'],
    isBursty: true,
  },

  // a pause and a limit each hold a task, and a skip or a postpone moves its next time
  { eventKindPrefix: 'kernel.held', operations: TASK_READS },
  { eventKindPrefix: 'kernel.released', operations: TASK_READS },
  { eventKindPrefix: 'kernel.question-', operations: TASK_READS },
  { eventKindPrefix: 'time.', operations: TASK_READS },
  { eventKindPrefix: 'conversation.quiet-', operations: TASK_READS },

  // a task's turn begins, uses tools and ends
  { eventKindPrefix: 'agent.', operations: [...TASK_READS, ...THREAD_READS], isBursty: true },

  // your message to the conversation also moves the next time of a task that waits for quiet
  { eventKindPrefix: 'threads.', operations: [...TASK_READS, ...THREAD_READS], isBursty: true },
];

export const tasksModule: WebModule = {
  name: 'tasks',
  nav: [{ label: 'Tasks', to: '/tasks' }],
  needs: ['tasks.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/tasks', component: TasksPage }),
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
  forgets: (subject) => ({ operation: 'tasks.forget', input: { taskID: subject.id } }),
  describeForget: describeTaskForget,
  useTimelineNotes: useTaskNotices,
  Notice: RestoredTasks,
};

function TaskRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const taskID = params['taskID'];

  invariant(taskID !== undefined, 'the task route names a task');

  return <TaskPage key={taskID} taskID={taskID} />;
}
