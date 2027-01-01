import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { ReadAct, WebModule } from '../../system/modules/types.ts';
import { CallBar } from './call-bar.tsx';
import { CallCover } from './call-cover.tsx';
import { CallSettingsPage, CallsPage } from './calls-page.tsx';
import { readCallsSearch } from './read-calls-search.ts';

// The Calls page, and the call of this tab above every other page and on the lock's cover.
export const callsModule: WebModule<'calls'> = {
  name: 'calls',
  nav: [{ label: 'Calls', to: '/calls' }],
  settings: { label: 'Call settings', to: '/call-settings' },
  needs: ['calls.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/call-settings',
      validateSearch: readCallsSearch,
      component: CallSettingsPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/calls',
      validateSearch: readCallsSearch,
      component: CallsRoute,
    }),
  ],
  watches: [
    { eventKindPrefix: 'calls.', operations: ['calls.read'] },
    { eventKindPrefix: 'threads.said', operations: ['threads.read'] },
    { eventKindPrefix: 'threads.heard', operations: ['threads.read'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['threads.message'],
      operations: ['threads.read'],
    },
  ],
  subjects: { types: ['calls.call'], name: () => Promise.resolve('a call') },
  popsUpAnywhere: (threadID) => threadID.startsWith('calls/'),
  Notice: CallBar,
  OnCover: CallCover,
  describeLock: describeCallLock,
};

function CallsRoute(): ReactNode {
  const ring = readCallsSearch(useSearch({ strict: false })).ring ?? null;

  return <CallsPage key={ring} ring={ring} />;
}

async function describeCallLock(read: ReadAct): Promise<string | null> {
  const calls = await read('calls.read', {});

  return calls.call?.isHere === true ? 'It ends the call that this browser carries.' : null;
}
