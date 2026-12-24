import type { AnyRoute } from '@tanstack/react-router';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useParams,
  useSearch,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ActivityPage } from '../activity/activity-page.tsx';
import { readActivitySearch } from '../activity/read-activity-search.ts';
import { FailuresPage } from '../failures/failures-page.tsx';
import { LockPage } from '../lock/lock-page.tsx';
import type { WebModule } from '../modules/types.ts';
import { QuestionPopup } from '../popup/question-popup.tsx';
import { QuestionPage } from '../questions/question-page.tsx';
import { QuestionsPage } from '../questions/questions-page.tsx';
import { FINISH_PATH } from '../sign-in/constants.ts';
import { FinishSignInPage } from '../sign-in/finish-sign-in-page.tsx';
import { AppShell } from './app-shell.tsx';
import { BrokenPage } from './broken-page.tsx';
import { MissingPage } from './missing-page.tsx';

export interface RouterContext {
  // ends the session on nixie; rejects when nixie did not confirm it
  readonly signOut: () => Promise<void>;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Root });

const questionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/approvals',
  component: QuestionsPage,
});

const questionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/approvals/$question',
  component: QuestionRoute,
});

const activityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/activity',
  component: ActivityRoute,
});

const failuresRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/failures',
  component: FailuresPage,
});

const lockRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lock',
  component: LockPage,
});

const finishSignInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: FINISH_PATH,
  component: FinishSignInPage,
});

// With no module on the home page, the open questions are the home page.
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: QuestionsPage,
});

// The system's own pages, then each module's, in the order the build lists the modules.
export function buildRouter(context: RouterContext, modules: readonly WebModule[]) {
  const moduleRoutes: AnyRoute[] = modules.flatMap((module) => [
    ...(module.routes?.(rootRoute) ?? []),
  ]);

  const ownsHome = modules.some((module) => module.nav?.some((entry) => entry.to === '/') === true);

  const routeTree = rootRoute.addChildren([
    questionsRoute,
    questionRoute,
    activityRoute,
    failuresRoute,
    lockRoute,
    finishSignInRoute,
    ...(ownsHome ? [] : [homeRoute]),
    ...moduleRoutes,
  ]);

  return createRouter({
    context,
    routeTree,
    scrollRestoration: true,
    defaultErrorComponent: BrokenPage,
    defaultNotFoundComponent: MissingPage,
  });
}

function Root(): ReactNode {
  const signOut = rootRoute.useRouteContext({
    select: (context: RouterContext) => context.signOut,
  });

  return (
    <AppShell signOut={signOut}>
      <QuestionPopup />
      <Outlet />
    </AppShell>
  );
}

function QuestionRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const questionID = params['question'] ?? '';

  return <QuestionPage key={questionID} questionID={questionID} />;
}

function ActivityRoute(): ReactNode {
  return (
    <ActivityPage actionID={readActivitySearch(useSearch({ strict: false })).action ?? null} />
  );
}
