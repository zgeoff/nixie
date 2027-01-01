import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { createCalls } from '@heynixie/calls';
import type { CallsOptions } from '@heynixie/calls';
import type { createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { createGrokVoice } from '@heynixie/speech-xai';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { resolveCallParent } from '../agents/resolve-call-parent.ts';
import { buildThreadLink } from './build-thread-link.ts';

type WiredHere =
  | 'threadSubjectType'
  | 'agentSubjectType'
  | 'resolveCallParent'
  | 'linkThread'
  | 'postReport'
  | 'pickSessionID'
  | 'speech';

interface ThreadReads {
  readonly ordinary: ReturnType<typeof createConversation>['ordinary'];
  readonly registry: ReturnType<typeof buildNixieAgents>;
}

// Calls in a browser, which Grok Voice speaks on once you paste a key for it.
export function buildNixieCalls(options: Omit<CallsOptions, WiredHere>, threads: ThreadReads) {
  const ordinary = threads.ordinary;

  invariant(ordinary !== undefined, 'a call belongs to an ordinary thread');

  return createCalls({
    ...options,
    speech: createGrokVoice({ clock: options.clock }),
    threadSubjectType: 'conversation.thread',
    agentSubjectType: AGENT_SUBJECT_TYPE,
    resolveCallParent: (wired, ask) =>
      resolveCallParent({ ordinary, registry: threads.registry }, wired, ask),
    linkThread: buildThreadLink,
    postReport: async (wired, report) => {
      await ordinary.postFeatureMessage(wired, { ...report, feature: 'calls' });
    },
    pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
  });
}
