import type { AnyRoute } from '@tanstack/react-router';
import {
  CatchBoundary,
  Navigate,
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useParams,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ActivityPage } from '../activity/activity-page.tsx';
import { readActivitySearch } from '../activity/read-activity-search.ts';
import { FailuresPage } from '../failures/failures-page.tsx';
import type { WebModule } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { PopupThreadsProvider } from '../questions/popup-threads-provider.tsx';
import { QuestionPage } from '../questions/question-page.tsx';
import { QuestionPopup } from '../questions/question-popup.tsx';
import { QuestionsPage } from '../questions/questions-page.tsx';
import { FINISH_PATH } from '../sign-in/constants.ts';
import { FinishSignInPage } from '../sign-in/finish-sign-in-page.tsx';
import { AppShell } from './app-shell.tsx';
import { BrokenPage } from './broken-page.tsx';
import { buildNavigation } from './build-navigation.ts';
import { collectSettingsPages } from './collect-settings-pages.ts';
import { PAGE_SCROLL_ID } from './constants.ts';
import { MissingPage } from './missing-page.tsx';
import { SettingsPage } from './settings-page.tsx';
import { TinkerPage } from './tinker-page.tsx';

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
export function buildRouter(context: RouterContext, modules: readonly WebModule<string>[]) {
  const moduleRoutes: AnyRoute[] = modules.flatMap((module) => [
    ...(module.routes?.(rootRoute) ?? []),
  ]);

  const settings = collectSettingsPages(modules);

  const ownsHome = moduleRoutes.some(
    (route) => 'path' in route.options && route.options.path === '/',
  );

  const routeTree = rootRoute.addChildren([
    ...(buildNavigation(modules, '/tinker').current === undefined
      ? []
      : [createRoute({ getParentRoute: () => rootRoute, path: '/tinker', component: TinkerPage })]),
    questionsRoute,
    questionRoute,
    activityRoute,
    failuresRoute,
    finishSignInRoute,
    ...(ownsHome ? [] : [homeRoute]),
    ...settings.map((definition) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: definition.page.to,
        component: () => <SettingsPage {...definition} />,
      }),
    ),
    ...moduleRoutes,
  ]);

  const navigation = { isNewPage: true };

  const router = createRouter({
    context,
    routeTree,
    scrollRestoration: true,

    // The router carries the scroll of any panel but the window over to the next page, so a page
    // that a link on a long page opened would start part-way down. Going back still restores the
    // panel. A change of the search alone, such as opening an image of the gallery, keeps it.
    scrollToTopSelectors: [
      () =>
        navigation.isNewPage
          ? document.querySelector(`[data-scroll-restoration-id="${PAGE_SCROLL_ID}"]`)
          : null,
    ],
    defaultErrorComponent: BrokenPage,
    defaultNotFoundComponent: MissingPage,
  });

  router.subscribe('onBeforeLoad', (event) => {
    navigation.isNewPage = event.pathChanged;
  });

  return router;
}

function Root(): ReactNode {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const modules = useWebModules();

  const signOut = rootRoute.useRouteContext({
    select: (context: RouterContext) => context.signOut,
  });

  const isFullWindow = modules.some((module) => module.fullWindow?.includes(pathname) === true);

  const moved = modules
    .flatMap((module) => module.settingsPanels ?? [])
    .find((panel) => panel.from === pathname);

  if (moved !== undefined) {
    return <Navigate replace to={moved.page.to} hash={pathname.slice(1)} />;
  }

  // a pop-up that threw takes no page with it, and each page tries it again
  const popup = (
    <CatchBoundary errorComponent={() => null} getResetKey={() => pathname}>
      <QuestionPopup isFullWindow={isFullWindow} />
    </CatchBoundary>
  );

  return (
    <PopupThreadsProvider>
      {isFullWindow ? (
        <>
          {popup}
          <Outlet />
        </>
      ) : (
        <AppShell popup={popup} signOut={signOut}>
          <Outlet />
        </AppShell>
      )}
    </PopupThreadsProvider>
  );
}

function QuestionRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const questionID = params['question'] ?? '';

  return <QuestionPage key={questionID} questionID={questionID} />;
}

function ActivityRoute(): ReactNode {
  const search = readActivitySearch(useSearch({ strict: false }));

  return <ActivityPage actionID={search.action} key={search.action} />;
}
