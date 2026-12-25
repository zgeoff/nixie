import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { ComputerPage } from './computer-page.tsx';
import { ComputerProvider } from './computer-provider.tsx';
import { HandOverNotice } from './hand-over-notice.tsx';
import { startScreenViewer } from './start-screen-viewer.ts';

export const computerModule: WebModule<'computer'> = {
  name: 'computer',
  nav: [{ label: 'Computer', to: '/computer' }],
  needs: ['computer.watch'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/computer', component: Computer }),
  ],
  watches: [
    { eventKindPrefix: 'computer.', operations: ['computer.read'] },

    // a forget takes the words of an ask to take over with no event of its own
    { eventKindPrefix: 'events.erased', operations: ['computer.read'] },
  ],
  Provider: ComputerProvider,
  Notice: HandOverNotice,
};

function Computer(): ReactNode {
  return <ComputerPage startViewer={startScreenViewer} />;
}
