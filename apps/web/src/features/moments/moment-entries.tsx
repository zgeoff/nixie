import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ActivityLink } from '../../system/activity/activity-link.tsx';
import { MessageBubble } from '../../system/design/message-bubble/message-bubble.tsx';
import { Reply } from '../../system/design/reply/reply.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { formatEntrySpeaker } from './format-entry-speaker.ts';
import type { MomentEntry, MomentMessage, MomentToolUse } from './types.ts';

export interface MomentEntriesProps {
  // the thread the moment is from
  readonly threadID: string;
  readonly entries: readonly MomentEntry[];
}

const list = css({ display: 'flex', flexDirection: 'column', gap: '3' });

// The conversation the moment holds, in order, with a gap where something was forgotten.
export function MomentEntries(props: MomentEntriesProps): ReactNode {
  return (
    <ol aria-label="Conversation" className={list}>
      {props.entries.map((entry, index) =>
        'messageID' in entry ? (
          <MessageEntry entry={entry} key={entry.messageID} threadID={props.threadID} />
        ) : (
          <ToolUseEntry entry={entry} key={entry.actionID ?? `tool-use-${String(index)}`} />
        ),
      )}
    </ol>
  );
}

interface MessageEntryProps {
  readonly threadID: string;
  readonly entry: MomentMessage;
}

const speaker = css({
  display: 'block',
  textStyle: 'menuGroup',
  color: 'text.muted',
  marginBottom: '6px',
});

function MessageEntry(props: MessageEntryProps): ReactNode {
  const entry = props.entry;
  const text = entry.text;
  const FileView = useWebModules().find((module) => module.FileView !== undefined)?.FileView;

  return (
    <li
      className={
        entry.who === 'user'
          ? css({ textAlign: 'right', '& > div': { textAlign: 'start' } })
          : undefined
      }
    >
      <strong className={speaker}>{formatEntrySpeaker(entry, props.threadID)}</strong>
      {text === null ? (
        <span className={pageStyles.muted}>
          This part is gone. It was forgotten, and the moment keeps its place.
        </span>
      ) : (
        <>
          {text !== '' &&
            (entry.who === 'user' ? (
              <MessageBubble>{text}</MessageBubble>
            ) : (
              <Reply>
                <ReplyText text={formatOutsideText(text)} />
              </Reply>
            ))}
          {(entry.fileIDs ?? []).map((file) =>
            FileView === undefined ? (
              <span className={pageStyles.muted} key={file}>
                A file · This nixie opens no files
              </span>
            ) : (
              <FileView file={file} key={file} />
            ),
          )}
          <EntryForget messageID={entry.messageID} threadID={props.threadID} />
        </>
      )}
    </li>
  );
}

interface EntryForgetProps {
  readonly messageID: string;
  readonly threadID: string;
}

function EntryForget(props: EntryForgetProps): ReactNode {
  const isCatchingUp = useCatchingUp('moments.read');
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  if (!isOpen) {
    return (
      <button
        className={css({
          color: 'textMuted',
          display: 'block',
          fontSize: 'sm',
          minHeight: '40px',
          cursor: 'pointer',
          marginTop: '1',
          _disabled: { cursor: 'default', opacity: 0.5 },
        })}
        disabled={isCatchingUp}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        Forget
      </button>
    );
  }

  const subject = { type: MESSAGE_SUBJECT_TYPE, id: props.messageID };

  return (
    <ForgetConfirmation
      {...(props.threadID === CONVERSATION_THREAD_ID
        ? {}
        : { call: { operation: 'kernel.forget' as const, input: { subject } } })}
      label="Forget this message"
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={() => {
        void queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.read') });
      }}
      question="Forget this message for good? nixie erases its text."
      shownBy="moments.read"
      subject={subject}
    />
  );
}

interface ToolUseEntryProps {
  readonly entry: MomentToolUse;
}

const opener = css({
  cursor: 'pointer',
  textAlign: 'start',
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
  textStyle: 'noteStrong',
  minHeight: '44px',
  paddingInline: '3',
  overflowWrap: 'anywhere',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
  _hover: { textDecoration: 'underline' },
});

function ToolUseEntry(props: ToolUseEntryProps): ReactNode {
  const entry = props.entry;
  const [isOpen, setOpen] = useState(false);

  return (
    <li>
      <button
        aria-expanded={isOpen}
        className={opener}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {entry.name} → {entry.outcome ?? 'still running when the moment was kept'}
      </button>
      {isOpen ? (
        <div className={pageStyles.stack}>
          <KeptWords text={entry.input} title="Input" />
          <KeptWords
            text={entry.result === null ? null : formatOutsideText(entry.result)}
            title="Result"
          />
          {entry.actionID === null ? null : (
            <ActivityLink actionID={entry.actionID}>See it in the activity</ActivityLink>
          )}
        </div>
      ) : null}
    </li>
  );
}

interface KeptWordsProps {
  readonly title: string;

  // null when the words were forgotten, or gone before the moment was kept
  readonly text: string | null;
}

const words = css({
  backgroundColor: 'surface',
  borderRadius: 'md',
  fontFamily: 'mono',
  fontSize: 'sm',
  maxHeight: 'min(45dvh, 24rem)',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  padding: '2',
  whiteSpace: 'pre-wrap',
});

function KeptWords(props: KeptWordsProps): ReactNode {
  return (
    <section aria-label={props.title}>
      <p className={speaker}>{props.title}</p>
      {props.text === null ? (
        <p className={pageStyles.muted}>The moment holds no words of this.</p>
      ) : (
        <pre className={words}>{props.text}</pre>
      )}
    </section>
  );
}
