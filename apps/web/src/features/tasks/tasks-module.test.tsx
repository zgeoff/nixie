import { expect, test } from 'bun:test';
import {
  Link,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { tasksModule } from './tasks-module.tsx';
import { buildMockRun } from './test-utils/build-mock-run.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

test.each(['agent.turn-ended', 'agent.input', 'threads.delivered'])(
  'it reads the tasks and their threads again on %s, which shows a task that you interrupted or that went on',
  (eventKind) => {
    expect(collectWatchedOperations(tasksModule.watches ?? [], eventKind)).toIncludeAllMembers([
      'tasks.list',
      'tasks.read',
      'threads.read',
      'agent.turns',
    ]);
  },
);

test('it opens the start and the message that a link in an address names', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'tasks.read': buildMockWholeTask({ threadID: 'tasks/task-1/start-2' }),
    'tasks.list': { otherWork: [], tasks: [buildMockTask()] },
    'tasks.runs': { runs: [buildMockRun()], passed: [], cursor: null },
    'threads.read': { entries: [], next: null },
    'agent.turns': [],
  });

  const root = createRootRoute();

  const start = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <Link hash="at-100" to="/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1">
        the task
      </Link>
    ),
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    routeTree: root.addChildren([start, ...(tasksModule.routes?.(root) ?? [])]),
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <RouterProvider router={router} />
      </UnsentProvider>
    </LiveProvider>,
    { nixie: stub.nixie, modules: [tasksModule] },
  );

  const link = await rendered.findByRole('link', { name: 'the task' });

  await user.click(link);
  await rendered.findByText(/the start that opened/u);

  expect({
    path: router.state.location.pathname,
    search: router.state.location.search,
    hash: router.state.location.hash,
  }).toStrictEqual({
    path: '/tasks/task-1',
    search: { thread: 'tasks/task-1/start-1' },
    hash: 'at-100',
  });
});

test('it posts a message written on the page of a task to that task', async () => {
  const stub = buildStubNixie({
    'tasks.post': { kind: 'sent', messageID: 'message-1', woke: false, note: null },
  });

  const [send] = tasksModule.sends ?? [];

  await send?.post(
    stub.nixie.client,
    {
      about: { type: 'tasks.task', id: 'task-7' },
      text: 'Plant the beans first.',
      files: [],
      zone: 'Asia/Tokyo',
      writtenAtMs: 1_800_000_000_000,
    },
    'press-1',
  );

  expect({ operation: send?.operation, calls: stub.calls }).toStrictEqual({
    operation: 'tasks.post',
    calls: [
      {
        operation: 'tasks.post',
        input: { to: 'task-7', text: 'Plant the beans first.', zone: 'Asia/Tokyo' },
        clientActionID: 'press-1',
      },
    ],
  });
});
