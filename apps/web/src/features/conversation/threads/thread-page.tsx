import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Fragment, useEffect, useState } from 'react';
import { css } from '../../../styled-system/css';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { useActors } from '../../../system/actors/use-actors.ts';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { usePopupQuestions } from '../../../system/questions/use-popup-questions.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { UnsentEntry } from '../../../system/unsent/types.ts';
import { UnsentItem } from '../../../system/unsent/unsent-item.tsx';
import { useUnsentMessages } from '../../../system/unsent/use-unsent-messages.ts';
import { ConversationScroller } from '../conversation-scroller.tsx';
import { MessageItem } from '../message-item.tsx';
import { pickPostedMessageID } from '../pick-posted-message-id.ts';
import { toMessageAnchor } from '../to-message-anchor.ts';
import { formatThreadState } from './format-thread-state.ts';
import { formatThreadSubject } from './format-thread-subject.ts';
import { StopCheckControl } from './stop-check-control.tsx';
import { ThreadLink } from './thread-link.tsx';
import { ThreadMessageBox } from './thread-message-box.tsx';
import type { ThreadHistoryPage } from './types.ts';
import { useThreadChecks } from './use-thread-checks.tsx';
import { useThreadHistory } from './use-thread-history.ts';

export interface ThreadPageProps {
  readonly threadID: string;

  // the message that a link opens the thread at
  readonly linkedMessageID?: string | undefined;
}

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  inset: '0',
  position: 'absolute',
});

const column = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '4',
  width: 'full',
});

const messageList = css({ display: 'flex', flexDirection: 'column', gap: '3', paddingBlock: '4' });

const composerBar = css({
  borderTopWidth: '1px',
  paddingBlock: '3',
  '& > *': { marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', width: 'full' },
});

// One thread, a check's or your own: how it stands, its history, and the message box. You read and
// write it the same way while its check works, waits or has finished.
export function ThreadPage(props: ThreadPageProps): ReactNode {
  const threadID = props.threadID;
  const history = useThreadHistory(threadID, props.linkedMessageID);
  const checks = useThreadChecks(threadID);
  const actors = useActors();
  const unsent = useUnsentMessages();
  const [sends, setSends] = useState(0);
  const thread = history.thread;

  usePopupQuestions([...(thread?.questionIDs ?? []), ...checks.questionIDs]);

  const shownIDs = new Set(history.messages.map((message) => message.messageID));

  const entries = unsent.entries.filter(
    (entry) =>
      entry.message.operation === 'conversation.send' && entry.message.about?.id === threadID,
  );

  const unshown = entries.filter((entry) => {
    const messageID = pickPostedMessageID(entry);

    return messageID === null || !shownIDs.has(messageID);
  });

  useReadOnceSent(entries, history.readAgain);

  return (
    <main className={layout}>
      <div className={column}>
        <Link className={pageStyles.link} to="/threads">
          Threads
        </Link>
        {thread === undefined ? null : <ThreadHead thread={thread} />}
        <ThreadReadStatus
          error={history.error}
          isRead={thread !== undefined}
          onRetry={history.readAgain}
        />
        {checks.isFailed ? (
          <p role="alert">
            The status of checks did not load.{' '}
            <button className={pageStyles.button} onClick={checks.retry} type="button">
              Load it again
            </button>
          </p>
        ) : null}
      </div>
      <ConversationScroller
        anchor={
          props.linkedMessageID === undefined ? undefined : toMessageAnchor(props.linkedMessageID)
        }
        arrivals={history.messages.length + entries.length}
        sends={sends}
        startKey={history.messages[0]?.messageID}
      >
        <div className={column}>
          {history.hasEarlier ? (
            <button
              className={pageStyles.button}
              disabled={history.isEarlierLoading}
              onClick={history.readEarlier}
              type="button"
            >
              Show earlier messages
            </button>
          ) : null}
          <ol aria-label="Messages" className={messageList}>
            {history.messages.map((message) => (
              <Fragment key={message.messageID}>
                <MessageItem actors={actors} message={message} onForgotten={history.readAgain} />
                {checks.renderAfter(message.messageID)}
              </Fragment>
            ))}
            {unshown.map((entry) => (
              <UnsentItem
                entry={entry}
                key={entry.message.clientActionID}
                onDiscard={unsent.discard}
                onSend={unsent.send}
              />
            ))}
          </ol>
        </div>
      </ConversationScroller>
      {thread === undefined ? null : (
        <div className={composerBar}>
          {thread.startMessageID !== undefined &&
          (thread.state === 'active' || thread.state === 'waiting') ? (
            <StopCheckControl
              startMessageID={thread.startMessageID}
              status={formatState(thread) ?? ''}
              threadID={threadID}
            />
          ) : null}
          <div>
            <ThreadMessageBox
              onSend={() => {
                setSends(sends + 1);
              }}
              threadID={threadID}
            />
          </div>
        </div>
      )}
    </main>
  );
}

// Reads the thread again once nixie holds a message you sent, so it shows without live updates.
function useReadOnceSent(entries: readonly UnsentEntry[], readAgain: () => void): void {
  const sent = entries.findLast((entry) => entry.state === 'sent');
  const sentID = sent === undefined ? null : pickPostedMessageID(sent);

  useEffect(() => {
    if (sentID !== null) {
      readAgain();
    }
  }, [sentID, readAgain]);
}

interface ThreadHeadProps {
  readonly thread: ThreadHistoryPage;
}

function ThreadHead(props: ThreadHeadProps): ReactNode {
  const thread = props.thread;
  const state = formatState(thread);

  return (
    <header className={pageStyles.actions}>
      <h1 className={pageStyles.heading}>{formatThreadSubject(thread.subject)}</h1>
      {state === null ? null : <span className={pageStyles.muted}>{state}</span>}
      {(thread.questionIDs ?? []).map((questionID) => (
        <Link
          className={pageStyles.link}
          key={questionID}
          params={{ question: questionID }}
          to="/approvals/$question"
        >
          Review request
        </Link>
      ))}
      {thread.origin === undefined ? null : (
        <ThreadLink messageID={thread.origin.messageID} threadID={thread.origin.threadID}>
          Open the request
        </ThreadLink>
      )}
      {thread.messageID === undefined ? null : (
        <ThreadLink messageID={thread.messageID} threadID={thread.threadID}>
          Go to the answer
        </ThreadLink>
      )}
    </header>
  );
}

function formatState(thread: ThreadHistoryPage): string | null {
  return formatThreadState(thread.state, (thread.questionIDs ?? []).length > 0);
}

interface ThreadReadStatusProps {
  readonly error: Error | null;
  readonly isRead: boolean;
  readonly onRetry: () => void;
}

function ThreadReadStatus(props: ThreadReadStatusProps): ReactNode {
  if (props.error === null) {
    return props.isRead ? null : <p className={pageStyles.muted}>Loading the thread…</p>;
  }

  if (readRefusalKind(props.error) === 'not-found') {
    return <p role="alert">No thread has this ID. It may be forgotten.</p>;
  }

  return (
    <p role="alert">
      The thread did not load. {describeRequestError(props.error)}{' '}
      <button className={pageStyles.button} onClick={props.onRetry} type="button">
        Load it again
      </button>
    </p>
  );
}
