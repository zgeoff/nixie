import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { useActors } from '../../../system/actors/use-actors.ts';
import { useLiveUnavailable } from '../../../system/live/use-live-unavailable.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { mergeMessages } from '../merge-messages.ts';
import { OutboxContext } from '../outbox-context.ts';
import { pickPostedMessageID } from '../pick-posted-message-id.ts';
import { ThreadConversation } from '../thread-conversation.tsx';
import type { ThreadID } from '../types.ts';
import { useOutbox } from '../use-outbox.ts';
import { ThreadHeartbeat } from './thread-heartbeat.tsx';
import { ThreadParticipantControls } from './thread-participant-controls.tsx';
import { toThreadMessage } from './to-thread-message.ts';
import type { Participant } from './types.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadDraft } from './use-thread-draft.ts';
import { useThreadHistory } from './use-thread-history.ts';
import { useThreadPreviews } from './use-thread-previews.ts';

const noParticipants: readonly Participant[] = [];

export interface ThreadPageProps {
  readonly threadID: ThreadID;
  readonly linkedMessageID?: string | undefined;
}

export function ThreadPage(props: ThreadPageProps): ReactNode {
  const linkedThreadID = props.threadID;
  const linkedMessageID = props.linkedMessageID;
  const queryClient = useQueryClient();
  const actors = useActors();
  const agents = useThreadAgents();
  const modules = useWebModules();
  const originalOutbox = use(OutboxContext);
  const isLiveUnavailable = useLiveUnavailable();
  const [wantedPages, setWantedPages] = useState(0);
  const [erased, setErased] = useState<readonly string[]>([]);

  const onErased = useCallback((messageID: string) => {
    setErased((current) => (current.includes(messageID) ? current : [...current, messageID]));
  }, []);

  const read = useThreadHistory(linkedThreadID, onErased);
  const history = read.history;
  const thread = history.data?.pages[0]?.thread;

  // A link can name a participant's inbox. Only the history read takes an inbox as an alias.
  const threadID = thread?.threadID ?? linkedThreadID;
  const isOriginal = threadID === CONVERSATION_THREAD_ID;
  const participants = thread?.participants ?? noParticipants;
  const [member] = participants;
  const membershipVersion = thread?.membershipVersion;
  const inboxID = member?.inboxID ?? (isOriginal ? CONVERSATION_THREAD_ID : null);
  const departed = history.data?.pages[0]?.departedParticipants ?? noParticipants;

  const draft = useThreadDraft(threadID, membershipVersion, [
    linkedThreadID,
    ...[...participants, ...departed].map((each) => each.inboxID),
  ]);

  const draftMembershipVersion = draft.draftMembershipVersion;
  const currentFields = membershipVersion === undefined ? undefined : { membershipVersion };

  const outbox = useOutbox(
    {
      about: { type: 'conversation.thread', id: threadID },
      operation: 'conversation.send',
      ...(draftMembershipVersion === undefined
        ? {}
        : { fields: { membershipVersion: draftMembershipVersion } }),
    },
    inboxID,
  );

  const [previousPosts] = useState(
    () =>
      new Set(
        outbox.entries.flatMap((entry) =>
          entry.state === 'sent' ? [entry.message.clientActionID] : [],
        ),
      ),
  );

  const names = new Map(
    (agents.agents ?? []).flatMap((agent) =>
      agent.name === null ? [] : [[agent.agentID, agent.name] as const],
    ),
  );

  // A retired or held agent stays in the thread, and no module can work with it.
  const inactive = new Set(
    (agents.agents ?? []).flatMap((agent) => (agent.state === 'active' ? [] : [agent.agentID])),
  );

  const pages = (history.data?.pages ?? []).toReversed();
  const visibleMessages = pages.flatMap((page) => page.messages);

  const messages = mergeMessages(
    visibleMessages.map((message) => toThreadMessage(message, actors.youID, names)),
    erased,
  );

  // The main conversation tells of its turn while its participants load.
  const inboxIDs = useMemo(() => {
    if (thread !== undefined) {
      return participants.map((each) => each.inboxID);
    }

    return inboxID === null ? [] : [inboxID];
  }, [inboxID, participants, thread]);

  const previews = useThreadPreviews(inboxIDs);
  const live = inboxID === null ? undefined : previews.get(inboxID);

  const linkedMessage =
    linkedMessageID === undefined
      ? undefined
      : messages.find(
          (message) =>
            message.messageID === linkedMessageID || message.sourceMessageID === linkedMessageID,
        );

  const pageCount = pages.length;

  // A read of the thread again cancels the load of older messages, and what loads above the message
  // you read can move the view away from the start. So the page still wants them until they load.
  const updateEarlierWanted = useCallback(
    (isWanted: boolean) => {
      if (isWanted) {
        setWantedPages(pageCount + 1);
      }
    },
    [pageCount],
  );

  const needsEarlier =
    pageCount < wantedPages || (linkedMessageID !== undefined && linkedMessage === undefined);

  const fetchNextPage = history.fetchNextPage;
  const hasNextPage = history.hasNextPage;
  const isFetching = history.isFetching;
  const isFetchNextPageError = history.isFetchNextPageError;

  useEffect(() => {
    if (needsEarlier && hasNextPage && !isFetching && !isFetchNextPageError) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, needsEarlier]);

  const refreshed = useRef(new Set<string>());
  const pendingEntries = outbox.entries;

  useEffect(() => {
    const settled = pendingEntries.filter(
      (entry) =>
        (entry.state === 'sent' || entry.state === 'refused') &&
        !refreshed.current.has(entry.message.clientActionID),
    );

    if (settled.length > 0) {
      for (const entry of settled) {
        refreshed.current.add(entry.message.clientActionID);
      }

      void readAgain(queryClient, [
        ...buildOperationKey('conversation.read-thread'),
        linkedThreadID,
      ]);
    }
  }, [pendingEntries, queryClient, linkedThreadID]);

  const entries = outbox.entries.filter(
    (entry) =>
      entry.state !== 'sent' ||
      (entry.isEarlier !== true &&
        !previousPosts.has(entry.message.clientActionID) &&
        !erased.includes(String(pickField(entry.value, 'messageID')))),
  );

  const oldEntries = isOriginal
    ? (originalOutbox?.entries.filter((entry) => entry.state !== 'sent') ?? [])
    : [];

  const oldActionIDs = new Set(oldEntries.map((entry) => entry.message.clientActionID));

  const agentLabel = member === undefined ? undefined : names.get(member.agentID);

  const readOn = async () => {
    await readAgain(queryClient, read.queryKey);
  };

  const readMembership = async () => {
    await Promise.all([
      readOn(),
      readAgain(queryClient, buildOperationKey('conversation.list')),
      readAgain(queryClient, buildOperationKey('conversation.find')),
    ]);
  };

  const loadedStatus = thread === undefined ? 'pending' : 'ready';
  const isFailed = history.isError && !isFetchNextPageError;
  const failedStatus = readRefusalKind(history.error) === 'unknown-thread' ? 'missing' : 'failed';
  const status = isFailed ? failedStatus : loadedStatus;

  // Who can be called shows only in the list of agents. When it fails to load, the server decides.
  const hasPanels = thread !== undefined && (agents.agents !== undefined || agents.isError);

  const panels = hasPanels
    ? modules.map((module) =>
        module.ThreadPanel === undefined ? null : (
          <module.ThreadPanel
            agents={participants
              .filter((each) => !inactive.has(each.agentID))
              .map((each) => ({
                agentID: each.agentID,
                name: names.get(each.agentID) ?? 'Agent',
              }))}
            key={`${module.name}/${threadID}`}
            threadID={threadID}
          />
        ),
      )
    : null;

  return (
    <ThreadConversation
      agentLabel={agentLabel}
      panels={panels}
      conversation={{
        status,
        messages,
        replies: live?.live.replies ?? [],
        turn: live?.live.turn ?? null,
        endedTurnIDs: live?.live.endedTurnIDs ?? [],
        isLiveUnavailable,
        hasEarlier: hasNextPage,
        pageStarts: pages.flatMap((page) =>
          page.messages.slice(0, 1).map((message) => message.atMs),
        ),
        isEarlierLoading: history.isFetchingNextPage,
        isEarlierFailed: isFetchNextPageError,
        onEarlierRetry: () => {
          void fetchNextPage({ cancelRefetch: false });
        },
        onReloadRetry: () => {
          void readOn();
        },
        onReadOn: readOn,
        onForgotten: (messageID) => {
          onErased(messageID);
          void readOn();
        },
      }}
      thread={thread}
      participants={
        thread === undefined
          ? undefined
          : (working) => (
              <ThreadParticipantControls
                agents={agents.agents}
                hasAgentsError={agents.isError}
                messages={visibleMessages.filter((message) => !erased.includes(message.messageID))}
                onChanged={readMembership}
                onRetryAgents={agents.refetch}
                thread={thread}
                workingInboxIDs={working}
              />
            )
      }
      settings={
        thread === undefined ? undefined : <ThreadHeartbeat key={threadID} thread={thread} />
      }
      inboxID={inboxID}
      isSendDisabled={membershipVersion === undefined}
      members={thread === undefined ? undefined : participants}
      departedMembers={history.data?.pages[0]?.departedParticipants}
      inactiveAgentIDs={inactive}
      names={names}
      previews={previews}
      erasedMessageIDs={erased}
      linkedMessageID={linkedMessage?.messageID ?? linkedMessageID}
      onEarlierWanted={updateEarlierWanted}
      draft={draft.draft}
      onDraftChange={draft.updateDraft}
      outbox={{
        ...outbox,
        entries: [...oldEntries, ...entries],

        // The turns that nixie stored tell whether it still works on a message sent before this page opened.
        sentMessageID: entries.some((entry) => pickPostedMessageID(entry) === outbox.sentMessageID)
          ? outbox.sentMessageID
          : null,
        send: (clientActionID) => {
          if (oldActionIDs.has(clientActionID)) {
            originalOutbox?.send(clientActionID);
          } else {
            outbox.send(clientActionID, currentFields);
          }
        },
      }}
      shownWait={live?.retryWait ?? null}
      threadID={threadID}
    />
  );
}
