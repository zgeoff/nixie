import { useEffect, useState } from 'react';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { InboxID } from '../../system/types.ts';
import type { UnsentDraft, UnsentEntry, UnsentSender } from '../../system/unsent/types.ts';
import { useUnsentMessages } from '../../system/unsent/use-unsent-messages.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import type { ComposedMessage } from './composer/types.ts';
import { pickPostedMessageID } from './pick-posted-message-id.ts';

export interface Outbox {
  // the messages of the conversation that nixie may not have
  readonly entries: readonly UnsentEntry[];

  // the newest message this tab sent that nixie took since the stream last opened
  readonly sentMessageID: string | null;
  readonly add: (message: ComposedMessage) => void;
  readonly send: UnsentSender['send'];
  readonly discard: (clientActionID: string) => void;
  readonly lookAgain: (messageID: string) => void;
}

// The messages this device wrote for the conversation before it was a thread, which it may still hold.
const original = { about: null, operation: 'conversation.post' };

interface TurnInput {
  readonly messageID: string;
  readonly clientActionID?: string;
}

export function useOutbox(
  destination: Pick<UnsentDraft, 'about' | 'operation' | 'fields'> = original,
  inboxID: InboxID | null = CONVERSATION_THREAD_ID,
): Outbox {
  const unsent = useUnsentMessages();
  const feed = useLiveFeed();
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const operation = destination.operation;
  const aboutID = destination.about?.id;
  const aboutType = destination.about?.type;
  const list = unsent.list;
  const entries = collectEntries(unsent.entries, operation, aboutType, aboutID);

  // A turn that ended while the stream was away leaves no word of its end. The stream tells of a turn
  // that still runs right after it opens, so no earlier send waits on its own.
  useEffect(() => {
    const inputs = new Map<string, readonly TurnInput[]>();
    const deliveredPosts = new Map<string, TurnInput>();
    const startedSends = new Map<string, string>();

    const readEntries = () => collectEntries(list(), operation, aboutType, aboutID);

    // The end preview can beat the log. Its turn-ended event follows every input in the log.
    const endInputs = (turnID: string) => {
      const messages = inputs.get(turnID);

      if (messages !== undefined) {
        inputs.delete(turnID);

        const currentEntries = readEntries();

        const completed = currentEntries.filter((entry) =>
          messages.some(
            (message) =>
              message.clientActionID === entry.message.clientActionID ||
              message.messageID === pickPostedMessageID(entry),
          ),
        );

        if (completed.length > 0) {
          const actionIDs = new Set(currentEntries.map((entry) => entry.message.clientActionID));

          setPassed(
            (current) =>
              new Set([
                ...[...current].filter((id) => actionIDs.has(id)),
                ...completed.map((entry) => entry.message.clientActionID),
              ]),
          );
        }
      }
    };

    const collectPosts = (currentEntries: readonly UnsentEntry[]) =>
      currentEntries
        .filter((entry) => entry.state === 'sending' || entry.state === 'sent')
        .map((entry) => entry.message.clientActionID);

    return feed.subscribe((event) => {
      if (event.kind === 'opened') {
        inputs.clear();
        deliveredPosts.clear();
        startedSends.clear();

        const posts = collectPosts(readEntries());

        setPassed(new Set(posts));
      } else if (event.kind === 'event' && event.event.subject.type === 'kernel.action') {
        const action = event.event;

        if (
          action.eventKind === 'kernel.action-started' &&
          pickField(action.clear, 'operation') === operation
        ) {
          const once = pickField(action.clear, 'once');

          const entry = readEntries().find(
            (candidate) =>
              once === `${candidate.message.sessionID}/${candidate.message.clientActionID}`,
          );

          if (entry !== undefined) {
            startedSends.set(action.subject.id, entry.message.clientActionID);
          }
        } else if (action.eventKind === 'kernel.action-settled') {
          startedSends.delete(action.subject.id);
        }
      } else if (
        event.kind === 'event' &&
        event.event.eventKind === 'threads.delivered' &&
        pickField(event.event.clear, 'threadID') === inboxID &&
        pickField(event.event.clear, 'type') === 'conversation.inbox-user' &&
        pickField(event.event.clear, 'wakes') === true
      ) {
        const post = event.event.references.find(
          (reference) =>
            reference.role === 'quotes' && reference.target.type === 'conversation.message',
        );

        if (post !== undefined) {
          const actionID = pickField(pickField(event.event.clear, 'from'), 'actionID');

          const clientActionID =
            typeof actionID === 'string' ? startedSends.get(actionID) : undefined;

          deliveredPosts.set(event.event.subject.id, {
            messageID: post.target.id,
            ...(clientActionID === undefined ? {} : { clientActionID }),
          });
        }
      } else if (
        event.kind === 'event' &&
        event.event.subject.type === 'agent.thread' &&
        event.event.subject.id === inboxID
      ) {
        const turnID = pickField(event.event.clear, 'turnID');
        const messageID = pickField(event.event.clear, 'messageID');

        if (typeof turnID !== 'string') {
          return;
        }

        if (event.event.eventKind === 'agent.input' && typeof messageID === 'string') {
          const input = deliveredPosts.get(messageID);

          if (input !== undefined) {
            deliveredPosts.delete(messageID);
            inputs.set(turnID, [...(inputs.get(turnID) ?? []), input]);
          }
        } else if (event.event.eventKind === 'agent.turn-ended') {
          endInputs(turnID);
        }
      }
    });
  }, [aboutID, aboutType, feed, inboxID, list, operation]);

  const newest = entries.findLast((entry) => {
    const messageID = pickPostedMessageID(entry);

    return (
      entry.state === 'sent' &&
      pickField(entry.value, 'wakes') !== false &&
      entry.isEarlier !== true &&
      !passed.has(entry.message.clientActionID) &&
      messageID !== null
    );
  });

  return {
    entries,
    sentMessageID: newest === undefined ? null : pickPostedMessageID(newest),
    add: (message) => {
      unsent.add({ ...destination, ...message });
    },
    send: unsent.send,
    discard: unsent.discard,
    lookAgain: unsent.lookAgain,
  };
}

function collectEntries(
  entries: readonly UnsentEntry[],
  operation: string,
  aboutType: string | undefined,
  aboutID: string | undefined,
): readonly UnsentEntry[] {
  return entries.filter(
    (entry) =>
      entry.message.operation === operation &&
      entry.message.about?.type === aboutType &&
      entry.message.about?.id === aboutID,
  );
}
