import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { ReadAct, WebModule } from '../../system/modules/types.ts';
import { CallBar } from './call-bar.tsx';
import { CallCover } from './call-cover.tsx';
import { CallSettingsPage } from './call-settings-page.tsx';
import { CallTranscriptPage } from './call-transcript-page.tsx';
import { describeCallMessage } from './describe-call-message.ts';
import { ThreadCalls } from './thread-calls.tsx';

// Calls on each thread's page, the transcript of each call, and the call of this tab above every
// other page and on the lock's cover.
export const callsModule: WebModule<'calls'> = {
  name: 'calls',
  accountUse: {
    event: 'calls.settings-changed',
    purpose: 'live-speech',
    read: 'calls.read',
    change: 'calls.change',
    allow: (connectionID) => ({ operation: 'calls.allow', input: { connectionID } }),
    choose: (choice) =>
      Promise.resolve({
        operation: 'calls.change',
        input: { connectionID: choice.connectionID, model: choice.model },
      }),
  },
  settings: { label: 'Call settings', to: '/call-settings' },
  needs: ['calls.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/call-settings',
      component: CallSettingsPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/call-transcript/$callID',
      component: CallTranscriptPage,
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
  linkSubject: (callID) => ({
    to: `/call-transcript/${encodeURIComponent(callID)}`,
    label: 'Transcript',
  }),
  describeMessage: describeCallMessage,
  popsUpAnywhere: (threadID) => threadID.startsWith('calls/'),
  ThreadPanel: ThreadCalls,
  Notice: CallBar,
  OnCover: CallCover,
  describeLock: describeCallLock,
};

async function describeCallLock(read: ReadAct): Promise<string | null> {
  const calls = await read('calls.read', {});

  return calls.call?.isHere === true ? 'Locking this browser will end your call.' : null;
}
