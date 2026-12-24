import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { DevicesPage } from './devices-page.tsx';
import { nameSessionSubject } from './name-session-subject.ts';

// The browsers signed in to nixie, which a card and an activity row name, with your passkeys.
export const devicesModule: WebModule = {
  name: 'devices',
  nav: [{ label: 'Devices', to: '/devices' }],
  needs: ['devices.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/devices', component: DevicesPage }),
  ],
  watches: [
    {
      eventKindPrefix: 'devices.',
      operations: ['devices.list', 'devices.list-passkeys', 'devices.read-lock'],
    },
  ],
  subjects: { types: ['devices.session'], name: nameSessionSubject },
};
