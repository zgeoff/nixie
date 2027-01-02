import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { createCalls } from '@heynixie/calls';
import type { CallsOptions } from '@heynixie/calls';
import type { createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { resolveCallParent } from '../agents/resolve-call-parent.ts';
import { resolveRingParent } from '../agents/resolve-ring-parent.ts';
import type { MediaProviders } from './build-media-providers.ts';
import type { buildNixieModels } from './build-nixie-models.ts';
import { buildThreadLink } from './build-thread-link.ts';

type WiredHere =
  | 'threadSubjectType'
  | 'agentSubjectType'
  | 'resolveCallParent'
  | 'resolveRingParent'
  | 'linkThread'
  | 'postReport'
  | 'pickSessionID'
  | 'speech';

interface ThreadReads {
  readonly ordinary: ReturnType<typeof createConversation>['ordinary'];
  readonly registry: ReturnType<typeof buildNixieAgents>;
}

export function buildNixieCalls(
  options: Omit<CallsOptions, WiredHere>,
  threads: ThreadReads,
  media: MediaProviders,
  models: ReturnType<typeof buildNixieModels>,
) {
  const [first] = media.speakers;
  const accounts = models.forPurpose('live-speech');
  const ordinary = threads.ordinary;

  invariant(ordinary !== undefined, 'a call belongs to an ordinary thread');

  return createCalls({
    ...options,
    speech: {
      suggestion: first,
      quote: models.quoteSpeech,
      describe: async (wired, connectionID) => {
        const account = await accounts.describe(wired, connectionID);

        const speaker =
          media.speakers.find((candidate) => candidate.id === account.providerID) ?? first;

        return { ...account, speaker };
      },
      allow: (wired, connectionID, action) =>
        accounts.allow(wired, connectionID, action, 'calls.allow'),
      resolve: async (wired, selection) => {
        if (selection.connectionID === undefined) {
          return null;
        }

        const read = await accounts.resolve(wired, {
          ...selection,
          connectionID: selection.connectionID,
        });

        if (read.kind !== 'ready') {
          return read;
        }

        if (read.actionID === null) {
          return null;
        }

        const adapter = media.speakers.find((candidate) => candidate.id === read.provider);

        if (adapter === undefined) {
          return null;
        }

        return {
          ...read.route,
          actionID: read.actionID,
          origin: read.origin,
          provider: read.provider,
          label: read.label,
          revision: read.revision,
          uses: read.uses,
          refused: (tx) => models.noteCredentialResult(tx, read, 'refused'),
          ...(read.wasRefused
            ? { accepted: (tx) => models.noteCredentialResult(tx, read, 'accepted') }
            : {}),
          open: (opening, context) => adapter.open(opening, { ...context, secret: read.secret }),
        };
      },
    },
    threadSubjectType: 'conversation.thread',
    agentSubjectType: AGENT_SUBJECT_TYPE,
    resolveCallParent: (wired, ask) =>
      resolveCallParent({ ordinary, registry: threads.registry }, wired, ask),
    resolveRingParent: (wired, action) =>
      resolveRingParent({ ordinary, registry: threads.registry }, wired, action),
    linkThread: buildThreadLink,
    postReport: async (wired, report) => {
      await ordinary.postFeatureMessage(wired, { ...report, feature: 'calls' });
    },
    pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
  });
}
