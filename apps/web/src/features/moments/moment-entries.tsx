import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ActivityLink } from '../../system/activity/activity-link.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { MessageActions } from '../../system/design/message-actions/message-actions.tsx';
import { MessageBubble } from '../../system/design/message-bubble/message-bubble.tsx';
import { Reply } from '../../system/design/reply/reply.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { SourceCode } from '../../system/text/source-code.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { formatEntrySpeaker } from './format-entry-speaker.ts';
import type { MomentEntry, MomentMessage, MomentToolUse } from './types.ts';

export interface MomentEntriesProps {
  // the thread the moment is from
  readonly threadID: string;
  readonly entries: readonly MomentEntry[];
}

const list = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '5',
  listStyleType: 'none',
  minWidth: '0',
});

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
  const [original, setOriginal] = useState(false);
  const [asking, setAsking] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  const text = forgotten ? null : entry.text;
  const mine = entry.who === 'user';
  const FileView = useWebModules().find((module) => module.FileView !== undefined)?.FileView;
  const isCatchingUp = useCatchingUp('moments.read');
  const queryClient = useQueryClient();
  const subject = { type: MESSAGE_SUBJECT_TYPE, id: entry.messageID };

  const actions = (
    <MessageActions
      disabled={isCatchingUp}
      onForget={() => {
        setAsking(true);
      }}
      atMs={entry.atMs}
      original={mine && text !== '' ? { isShown: original, onChange: setOriginal } : undefined}
    />
  );

  return (
    <li
      className={css({
        minWidth: '0',
        overflowWrap: 'anywhere',
        '&[data-user]': { textAlign: 'right', '& > div': { textAlign: 'start' } },
      })}
      data-user={mine || undefined}
    >
      <strong className={speaker}>{formatEntrySpeaker(entry, props.threadID)}</strong>
      {text === null ? (
        <span className={pageStyles.muted}>
          This part is gone. It was forgotten, and the moment keeps its place.
        </span>
      ) : (
        <>
          {mine && text !== '' ? (
            <MessageBubble>
              {original ? text : <ReplyText text={text} preserveLines />}
            </MessageBubble>
          ) : null}
          {(entry.fileIDs ?? []).map((file) =>
            FileView === undefined ? (
              <span className={pageStyles.muted} key={file}>
                A file · This nixie opens no files
              </span>
            ) : (
              <FileView file={file} key={file} />
            ),
          )}
          {entry.isCut ? (
            <span className={pageStyles.muted}>Only part of this message is shown.</span>
          ) : null}
          {mine ? (
            <div className={css({ display: 'flex', justifyContent: 'flex-end' })}>{actions}</div>
          ) : (
            <Reply summary={actions}>
              {entry.who === 'assistant' ? (
                <ReplyText text={formatOutsideText(text)} />
              ) : (
                <span className={css({ whiteSpace: 'pre-wrap' })}>{formatOutsideText(text)}</span>
              )}
            </Reply>
          )}
          {asking ? (
            <ForgetConfirmation
              {...(props.threadID === CONVERSATION_THREAD_ID
                ? {}
                : { call: { operation: 'kernel.forget' as const, input: { subject } } })}
              label="Forget this message"
              onClosed={() => {
                setAsking(false);
              }}
              onForgotten={() => {
                setForgotten(true);
                void queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.read') });
              }}
              question="This erases the message text from the original conversation and this moment."
              otherRecords="The rest of the conversation stays."
              shownBy="moments.read"
              subject={subject}
            />
          ) : null}
        </>
      )}
    </li>
  );
}

interface ToolUseEntryProps {
  readonly entry: MomentToolUse;
}

function ToolUseEntry(props: ToolUseEntryProps): ReactNode {
  const entry = props.entry;
  const [open, setOpen] = useState(false);

  return (
    <li>
      <Disclosure
        label={
          <span>
            Tool <code>{entry.name}</code>
          </span>
        }
        detail={entry.outcome ?? 'Still running when saved'}
        onToggle={(event) => {
          setOpen(event.currentTarget.open);
        }}
      >
        {open ? (
          <div
            className={css({
              display: 'grid',
              gap: '3',
              gridTemplateColumns: 'minmax(0,1fr)',
              padding: '3',
            })}
          >
            <p className={pageStyles.muted}>
              Tool call <ShownTime atMs={entry.atMs} />
              {entry.isCut ? ' · Partially shown' : null}
            </p>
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
      </Disclosure>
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
        <pre className={words}>
          <SourceCode
            text={props.text}
            language={/^[\s]*[[{]/u.test(props.text) ? 'json' : 'plaintext'}
          />
        </pre>
      )}
    </section>
  );
}
