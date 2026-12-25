import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { ReadAct, WebModule } from '../../system/modules/types.ts';
import { CallBar } from './call-bar.tsx';
import { CallCover } from './call-cover.tsx';
import { CallsPage } from './calls-page.tsx';
import { PastCallPage } from './past-call-page.tsx';
import { readCallsSearch } from './read-calls-search.ts';

// The Calls page, a page for each past call, and the call of this tab above every other page and on
// the lock's cover.
export const callsModule: WebModule = {
  name: 'calls',
  nav: [{ label: 'Calls', to: '/calls' }],
  needs: ['calls.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/calls',
      validateSearch: readCallsSearch,
      component: CallsRoute,
    }),
    createRoute({ getParentRoute: () => root, path: '/calls/$callID', component: PastCallRoute }),
  ],
  watches: [
    { eventKindPrefix: 'calls.', operations: ['calls.read', 'calls.list'] },
    { eventKindPrefix: 'threads.said', operations: ['threads.read'] },
    { eventKindPrefix: 'threads.heard', operations: ['threads.read'] },
    { eventKindPrefix: 'events.erased', operations: ['threads.read', 'calls.list'] },
  ],
  subjects: { types: ['calls.call'], name: () => Promise.resolve('a call') },
  Notice: CallBar,
  OnCover: CallCover,
  describeLock: describeCallLock,
};

function CallsRoute(): ReactNode {
  const ring = readCallsSearch(useSearch({ strict: false })).ring ?? null;

  return <CallsPage key={ring} ring={ring} />;
}

function PastCallRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const callID = params['callID'];

  invariant(callID !== undefined, 'the route of a past call names it');

  return <PastCallPage callID={callID} key={callID} />;
}

async function describeCallLock(read: ReadAct): Promise<string | null> {
  const calls = await read('calls.read', {});

  return calls.call?.isHere === true ? 'It ends the call that this browser carries.' : null;
}
