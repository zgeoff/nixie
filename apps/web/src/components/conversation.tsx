import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ThreadApprovalToasts } from '../approval/thread-approval-toasts';
import { useThreadApprovals } from '../approval/use-thread-approvals';
import { hasTaskMessage } from '../conversation/has-task-message';
import { isTranscriptRecord } from '../conversation/is-transcript-record';
import { useConversationRecords } from '../conversation/use-conversation-records';
import { useTranscriptSwitch } from '../conversation/use-transcript-switch';
import { isFeatureOn } from '../features/is-feature-on';
import { useFeatures } from '../features/use-features';
import { useMemoryNotices } from '../memory/use-memory-notices';
import { useOutbox } from '../outbox/use-outbox';
import { css } from '../styled-system/css';
import { BudgetNotice } from './budget-notice';
import { CompactionFailureNotice } from './compaction-failure-notice';
import { CompanySwitch } from './company-switch';
import { Composer } from './composer';
import { ConversationFailureNotice } from './conversation-failure-notice';
import { ConversationList } from './conversation-list';
import { ConversationScroller } from './conversation-scroller';
import { ThemePicker } from './theme-picker';
import { TranscriptSwitch } from './transcript-switch';
import { VoiceTypingControl } from './voice-typing-control';

export interface ConversationProps {
  readonly thread: string;

  readonly taskHeader?: ReactNode;

  readonly composerNotice?: ReactNode;

  readonly messageID?: string;
}

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  height: 'calc(100dvh - token(sizes.appBar))',
});

const header = css({ borderBottomWidth: '1px', paddingBlock: '1' });

const headerRow = css({
  alignItems: 'baseline',
  display: 'flex',
  fontSize: 'sm',
  gap: '4',
  justifyContent: 'space-between',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '4',
});

const headerControls = css({
  alignItems: 'baseline',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4',
  justifyContent: 'end',
  marginInlineStart: 'auto',
});

const taskHeaderRow = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
});

const composerNoticeRow = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '4',
});

const composerBar = css({
  borderTopWidth: '1px',
  paddingBlock: '3',
  '& > form': { marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', width: 'full' },
});

const notice = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

export function Conversation(props: ConversationProps): ReactNode {
  const messageOptions = props.messageID === undefined ? {} : { messageID: props.messageID };
  const [isEarlierWanted, setEarlierWanted] = useState(false);

  const conversation = useConversationRecords(props.thread, {
    ...messageOptions,
    isEarlierWanted,
  });

  const messageID = props.messageID;

  const isLinkedMessageShown =
    messageID !== undefined && hasTaskMessage(conversation.records, messageID);

  const scrolledTo = useRef<string | undefined>(undefined);
  const linkedMessageRef = useRef<HTMLLIElement | null>(null);

  const linkedOptions =
    messageID === undefined ? {} : { linkedMessage: { messageID, ref: linkedMessageRef } };

  // The scroller keeps the view at its end as records arrive, and this effect runs after the
  // scroller's, so the linked message wins.
  useEffect(() => {
    if (messageID === undefined || !isLinkedMessageShown || scrolledTo.current === messageID) {
      return;
    }

    scrolledTo.current = messageID;
    linkedMessageRef.current?.scrollIntoView({ block: 'center' });
  }, [isLinkedMessageShown, messageID]);

  const features = useFeatures();

  const outbox = useOutbox(conversation.forgottenClientMessageIDs, {
    resetSequence: conversation.liveResetSequence,
  });

  const [sends, setSends] = useState(0);
  const notices = useMemoryNotices(props.thread, conversation.records);
  const approvals = useThreadApprovals(conversation.records);
  const transcript = useTranscriptSwitch();

  if (conversation.status === 'pending') {
    return <p>Loading the conversation…</p>;
  }

  if (conversation.status === 'failed') {
    return <p role="alert">The conversation did not load. Reload the page to try again.</p>;
  }

  const records = conversation.records;

  const logged = transcript.isOn
    ? records
    : records.filter((record) => !isTranscriptRecord(record));

  const entries = outbox.entries.filter((entry) => entry.message.thread === props.thread);

  return (
    <main className={layout}>
      <header className={header}>
        <div className={headerRow}>
          <div className={headerControls}>
            {props.thread === 'conversation' && !conversation.unavailable && <CompanySwitch />}
            <VoiceTypingControl />
            <TranscriptSwitch isOn={transcript.isOn} onChange={transcript.setOn} />
            <ThemePicker />
          </div>
        </div>
        {props.taskHeader === undefined ? null : (
          <div className={taskHeaderRow}>{props.taskHeader}</div>
        )}
      </header>
      {conversation.unavailable ? <LiveUpdatesNotice /> : null}
      {conversation.isLinkedMessageFailed ? (
        <p className={notice} role="alert">
          The linked message did not load.{' '}
          <button onClick={conversation.onEarlierRetry} type="button">
            Load it again
          </button>
        </p>
      ) : null}
      {conversation.isEarlierFailed ? (
        <p className={notice} role="alert">
          The earlier messages did not load.{' '}
          <button onClick={conversation.onEarlierRetry} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {conversation.isEarlierLoading ? (
        <p className={notice} role="status">
          Loading earlier messages…
        </p>
      ) : null}
      <CompactionFailureNotice records={records} />
      {notices.isFailed ? <MemoryNoticesFailure onRetry={notices.retry} /> : null}
      <ConversationScroller
        arrivals={records.length + entries.length + notices.notices.length}
        onEarlierWanted={setEarlierWanted}
        sends={sends}
        startKey={records[0]?.sequence}
      >
        <ConversationList
          {...linkedOptions}
          activityText={conversation.activityText}
          entries={entries}
          notices={notices.notices}
          onDiscard={outbox.discard}
          onRetry={outbox.retry}
          records={logged}
          taskMessageLayout={props.thread === 'conversation' ? 'line' : 'block'}
        />
      </ConversationScroller>
      <ThreadApprovalToasts approvals={approvals} />
      <BudgetNotice records={records} />
      <ConversationFailureNotice lastStepEnd={conversation.lastStepEnd} records={records} />
      <div className={composerBar}>
        {props.composerNotice === undefined ? (
          <Composer
            hasAudio={isFeatureOn(features, 'listen')}
            onSend={(message) => {
              setSends(sends + 1);

              outbox.add({
                ...message,
                clientMessageId: crypto.randomUUID(),
                thread: props.thread,
              });
            }}
          />
        ) : (
          <div className={composerNoticeRow}>{props.composerNotice}</div>
        )}
      </div>
    </main>
  );
}

function LiveUpdatesNotice(): ReactNode {
  return (
    <p className={notice} role="status">
      Live updates unavailable
    </p>
  );
}

interface MemoryNoticesFailureProps {
  readonly onRetry: () => void;
}

function MemoryNoticesFailure(props: MemoryNoticesFailureProps): ReactNode {
  return (
    <p className={notice} role="status">
      Memory notices did not load.{' '}
      <button onClick={props.onRetry} type="button">
        Try again
      </button>
    </p>
  );
}
