import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { ModelsPage } from './models-page.tsx';

export const modelsModule: WebModule<'models'> = {
  name: 'models',
  nav: [{ label: 'Models', to: '/models' }],
  needs: ['models.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/models', component: ModelsPage }),
  ],
  watches: [
    { eventKindPrefix: 'models.', operations: ['models.read', 'models.read-sign-in'] },

    // a plan's sign-in ends in the vault
    { eventKindPrefix: 'secrets.', operations: ['models.read'] },
  ],
  readProviderNames: async (read) => {
    const models = await read('models.read', {});

    return models.providers.map((provider) => ({ id: provider.id, name: provider.name }));
  },
};
