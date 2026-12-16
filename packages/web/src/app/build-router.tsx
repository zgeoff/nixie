import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ActivityPage } from '../activity/activity-page.tsx';
import { ApprovalsPage } from '../approval/approvals-page.tsx';
import { AppShell } from '../components/app-shell.tsx';
import { Conversation } from '../components/conversation.tsx';
import type { MemorySearch } from '../memory/memory-page.tsx';
import { MemoryPage } from '../memory/memory-page.tsx';
import { NotePage } from '../notebook/note-page.tsx';
import type { NotebookSearch } from '../notebook/notebook-page.tsx';
import { NotebookPage } from '../notebook/notebook-page.tsx';
import { RemindersPage } from '../reminders/reminders-page.tsx';
import { TasksPage } from '../tasks/tasks-page.tsx';

export interface RouterContext {
  // ends the session on nixie; rejects when nixie did not confirm it
  readonly signOut: () => Promise<void>;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Root });

const conversationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Conversation,
});

const approvalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/approvals',
  component: ApprovalsPage,
});

const activityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/activity',
  component: ActivityPage,
});

const notebookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notebook',
  validateSearch: (search: Record<string, unknown>): NotebookSearch => {
    const query = readText(search['query']);
    const tag = readText(search['tag']);

    return {
      ...(query === undefined ? {} : { query }),
      ...(tag === undefined ? {} : { tag }),
      ...(search['retired'] === true ? { retired: true } : {}),
    };
  },
  component: Notebook,
});

const noteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notebook/$noteID',
  component: Note,
});

const remindersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reminders',
  component: RemindersPage,
});

const tasksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks',
  component: TasksPage,
});

const memoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/memory',
  validateSearch: (search: Record<string, unknown>): MemorySearch => {
    const query = readText(search['query']);
    const item = readText(search['item']);

    return { ...(query === undefined ? {} : { query }), ...(item === undefined ? {} : { item }) };
  },
  component: Memory,
});

const routeTree = rootRoute.addChildren([
  conversationRoute,
  approvalsRoute,
  activityRoute,
  notebookRoute,
  noteRoute,
  remindersRoute,
  tasksRoute,
  memoryRoute,
]);

export function buildRouter(context: RouterContext) {
  return createRouter({ context, routeTree, scrollRestoration: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof buildRouter>;
  }
}

function Root(): ReactNode {
  const context = rootRoute.useRouteContext();

  return (
    <AppShell signOut={context.signOut}>
      <Outlet />
    </AppShell>
  );
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function Notebook(): ReactNode {
  const navigate = notebookRoute.useNavigate();

  return (
    <NotebookPage
      key={JSON.stringify(notebookRoute.useSearch())}
      onSearch={(search) => {
        void navigate({ search });
      }}
      search={notebookRoute.useSearch()}
    />
  );
}

function Note(): ReactNode {
  const params = noteRoute.useParams();

  return <NotePage key={params.noteID} noteID={params.noteID} />;
}

function Memory(): ReactNode {
  const navigate = memoryRoute.useNavigate();

  return (
    <MemoryPage
      onSearch={(search) => {
        void navigate({ search });
      }}
      search={memoryRoute.useSearch()}
    />
  );
}
