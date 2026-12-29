import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { ServersPage } from './servers-page.tsx';

export const mcpModule: WebModule<'mcp'> = {
  name: 'mcp',
  nav: [{ label: 'Servers', to: '/servers' }],
  needs: ['mcp.list-servers'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/servers', component: ServersPage }),
  ],
  watches: [{ eventKindPrefix: 'mcp.', operations: ['mcp.list-servers'] }],
  signInOperations: ['mcp.sign-in'],
};
