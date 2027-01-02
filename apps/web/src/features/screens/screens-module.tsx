import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { FullScreenPage } from './full-screen-page.tsx';
import { nameScreenSubject } from './name-screen-subject.ts';
import { OwnScreenPage } from './own-screen-page.tsx';
import { ScreensPage } from './screens-page.tsx';
import { ScreensProvider } from './screens-provider.tsx';
import { WallScreen } from './wall-screen.tsx';
import { WidgetsPage } from './widgets-page.tsx';

const LISTS = [
  'screens.list',
  'screens.list-layouts',
  'screens.list-widgets',
  'screens.read-widget',
] as const;

const FULL_PATH = '/screen';

export const screensModule: WebModule<'screens'> = {
  name: 'screens',
  nav: [
    { label: "This browser's screen", to: '/my-screen' },
    { label: 'All screens', to: '/screens' },
    { label: 'Widgets', to: '/widgets' },
  ],
  needs: ['screens.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/widgets', component: WidgetsPage }),
    createRoute({ getParentRoute: () => root, path: FULL_PATH, component: FullScreenRoute }),
    createRoute({ getParentRoute: () => root, path: '/my-screen', component: OwnScreenPage }),
    createRoute({ getParentRoute: () => root, path: '/screens', component: ScreensPage }),
  ],
  fullWindow: [FULL_PATH],
  watches: [
    { eventKindPrefix: 'screens.', operations: [...LISTS] },
    { eventKindPrefix: 'devices.', operations: ['screens.list'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['screens.'],
      operations: [...LISTS],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['files.file'],
      operations: ['screens.read-widget'],
    },
  ],
  subjects: {
    types: ['screens.screen', 'screens.widget', 'screens.instance'],
    name: nameScreenSubject,
  },
  erasingOperations: ['screens.forget-widget'],
  Provider: ScreensProvider,
  sessionPage: { sessionKind: 'screen', Page: WallScreen },
};

function FullScreenRoute(): ReactNode {
  const navigate = useNavigate();

  return (
    <FullScreenPage
      onClose={() => {
        void openOwnScreen(() => navigate({ to: '/my-screen' }));
      }}
    />
  );
}

// Full screen belongs to the document, which outlives this page, so it is left first.
async function openOwnScreen(navigate: () => Promise<void>): Promise<void> {
  if (globalThis.document.fullscreenElement !== null) {
    try {
      await globalThis.document.exitFullscreen();
    } catch {
      // a refused exit still returns to this browser’s screen
    }
  }

  await navigate();
}
