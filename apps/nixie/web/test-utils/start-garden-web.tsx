import { startWeb } from '@heynixie/web';
import type { WebModule } from '@heynixie/web';
import { buildConversationModule } from '@heynixie/web/modules';
import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';

// The web entry of a made-up second distribution. No nixie installs an orchard, so its page never
// shows.
const gardenModules: readonly WebModule<string>[] = [
  // The garden listens to every recording, so the composer always offers one.
  buildConversationModule({ useCanListen: () => true }),
  {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => <h1>What grows now</h1>,
      }),
    ],
  },
  {
    name: 'shed',
    nav: [{ label: 'Shed', to: '/shed' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/shed',
        component: () => <h1>Every tool you own</h1>,
      }),
    ],
  },
  {
    name: 'weather',
    nav: [{ label: 'Weather', to: '/weather' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/weather',
        component: () => <h1>Rain this week</h1>,
      }),
    ],
  },
  {
    name: 'orchard',
    needs: ['orchard.list-trees'],
    nav: [{ label: 'Orchard', to: '/orchard' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/orchard',
        component: () => <h1>Every tree</h1>,
      }),
    ],
  },
];

startWeb({ modules: gardenModules });
