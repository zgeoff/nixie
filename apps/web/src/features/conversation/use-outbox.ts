import { useEffect, useRef, useState } from 'react';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { UnsentDraft, UnsentEntry, UnsentSender } from '../../system/unsent/types.ts';
import { useUnsentMessages } from '../../system/unsent/use-unsent-messages.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { EMPTY_DRAFT } from './composer/constants.ts';
import type { ComposedMessage, Draft } from './composer/types.ts';
import { pickPostedMessageID } from './pick-posted-message-id.ts';

export interface Outbox {
  readonly isShown: { current: boolean };

  // the messages of the conversation that nixie may not have
  readonly entries: readonly UnsentEntry[];

  // the newest message this tab sent that nixie took since the stream last opened
  readonly sentMessageID: string | null;
  readonly add: (message: ComposedMessage) => void;
  readonly send: UnsentSender['send'];
  readonly discard: (clientActionID: string) => void;
  readonly lookAgain: (messageID: string) => void;

  // the words and the files in the composer that you have not sent yet
  readonly draft: Draft;
  readonly updateDraft: (change: (draft: Draft) => Draft) => void;
}

// The conversation's own messages among the unsent ones, and the composer's draft, which lives in
// this page alone.
const original = { about: null, operation: 'conversation.post' };

export function useOutbox(
  destination: Pick<UnsentDraft, 'about' | 'operation' | 'fields'> = original,
  inboxID = CONVERSATION_THREAD_ID,
): Outbox {
  const unsent = useUnsentMessages();
  const feed = useLiveFeed();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());

  const entries = unsent.entries.filter(
    (entry) =>
      entry.message.operation === destination.operation &&
      entry.message.about?.type === destination.about?.type &&
      entry.message.about?.id === destination.about?.id,
  );

  const latest = useRef(entries);
  const isShown = useRef(false);

  latest.current = entries;

  // A turn that ended while the stream was away leaves no word of its end. The stream tells of a turn
  // that still runs right after it opens, so no earlier send waits on its own.
  useEffect(() => {
    const turns = new Map<string, readonly string[]>();
    const inputs = new Map<string, readonly string[]>();

    // The end preview can beat the log. Its turn-ended event follows every input in the log.
    const endInputs = (turnID: string) => {
      const messages = inputs.get(turnID);

      if (messages !== undefined) {
        inputs.delete(turnID);

        const posted = new Set(latest.current.map(pickPostedMessageID));

        setTaken((current) => {
          const previous = [...current].filter((id) => posted.has(id));

          return new Set([...previous, ...messages]);
        });
      }
    };

    const collectPosts = () =>
      latest.current
        .filter((entry) => entry.state === 'sending' || entry.state === 'sent')
        .map((entry) => entry.message.clientActionID);

    return feed.subscribe((event) => {
      if (event.kind === 'opened') {
        turns.clear();
        inputs.clear();

        setTaken(new Set());
        setPassed(new Set(collectPosts()));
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
          inputs.set(turnID, [...(inputs.get(turnID) ?? []), messageID]);
        } else if (event.event.eventKind === 'agent.turn-ended') {
          endInputs(turnID);
        }
      } else if (event.kind === 'preview' && event.preview.threadID === inboxID) {
        const preview = event.preview;

        if (preview.kind === 'turn-started') {
          turns.set(preview.turnID, collectPosts());
        } else if (preview.kind === 'turn-ended') {
          const posts = collectPosts();
          const answered = turns.get(preview.turnID) ?? (isShown.current ? [] : posts);

          turns.delete(preview.turnID);

          endInputs(preview.turnID);

          setPassed(
            (current) => new Set(posts.filter((id) => current.has(id) || answered.includes(id))),
          );
        }
      }
    });
  }, [feed, inboxID]);

  const newest = entries.findLast((entry) => {
    const messageID = pickPostedMessageID(entry);

    return (
      entry.state === 'sent' &&
      pickField(entry.value, 'wakes') !== false &&
      entry.isEarlier !== true &&
      !passed.has(entry.message.clientActionID) &&
      messageID !== null &&
      !taken.has(messageID)
    );
  });

  return {
    isShown,
    entries,
    sentMessageID: newest === undefined ? null : pickPostedMessageID(newest),
    draft,
    updateDraft: setDraft,
    add: (message) => {
      unsent.add({ ...destination, ...message });
    },
    send: unsent.send,
    discard: unsent.discard,
    lookAgain: unsent.lookAgain,
  };
}
