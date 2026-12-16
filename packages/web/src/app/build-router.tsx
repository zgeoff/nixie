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

export interface RouterContext {
  readonly onSignOut: () => void;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Root });

const conversationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ConversationPage,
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

const routeTree = rootRoute.addChildren([conversationRoute, approvalsRoute, activityRoute]);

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
    <AppShell onSignOut={context.onSignOut}>
      <Outlet />
    </AppShell>
  );
}

function ConversationPage(): ReactNode {
  const context = rootRoute.useRouteContext();

  return <Conversation onSignedOut={context.onSignOut} />;
}
