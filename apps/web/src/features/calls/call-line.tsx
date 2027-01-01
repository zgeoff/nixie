import type { OutputOf } from '@heynixie/contract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { runRead } from '../../system/act/run-read.ts';
import { MessageBubble } from '../../system/design/message-bubble/message-bubble.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { MessageForgetControl } from '../../system/forget/message-forget-control.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CALL_LINE_KEY } from './constants.ts';
import { dropLineWords } from './drop-line-words.ts';

export interface CallLineProps {
  readonly line: ThreadLogMessage;
  readonly agentName: string | undefined;
}

// One thing that was said on a call, which you can forget by itself.
export function CallLine(props: CallLineProps): ReactNode {
  const line = props.line;
  const isYours = line.who === 'user';
  const queryClient = useQueryClient();
  const [isForgottenHere, setForgottenHere] = useState(false);

  const refreshAfterForget = async (): Promise<void> => {
    await dropLineWords(queryClient, line.messageID);
    await readAgain(queryClient, buildOperationKey('threads.read'));
  };

  const forget = (
    <MessageForgetControl
      call={{
        operation: 'kernel.forget',
        input: { subject: { type: MESSAGE_SUBJECT_TYPE, id: line.messageID } },
      }}
      messageID={line.messageID}
      noun="line"
      onForgotten={() => {
        setForgottenHere(true);
        void refreshAfterForget();
      }}
      shownBy="threads.read"
    />
  );

  const words = line.isCut ? (
    <LongLine line={line} forget={forget} />
  ) : (
    <>
      <SpokenLine isYours={isYours} text={line.text} />
      {forget}
    </>
  );

  return (
    <li
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '1',
        overflowWrap: 'anywhere',
        '&[data-you]': { alignItems: 'flex-end' },
        '& > button': { alignSelf: 'flex-start' },
        '&[data-you] > button': { alignSelf: 'flex-end' },
      })}
      data-you={isYours || undefined}
    >
      <div className={pageStyles.actions}>
        <strong className={css({ textStyle: 'menuPlace' })}>
          {isYours ? 'You' : (props.agentName ?? 'nixie')}
        </strong>
        <span className={pageStyles.muted}>
          <ShownTime atMs={line.atMs} />
        </span>
      </div>
      {line.text === null || isForgottenHere ? (
        <span className={pageStyles.muted}>— forgotten</span>
      ) : (
        words
      )}
      {isForgottenHere ? <AfterForgetLines /> : null}
    </li>
  );
}

interface LongLineProps {
  readonly forget: ReactNode;
  readonly line: ThreadLogMessage;
}

function LongLine(props: LongLineProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const line = props.line;

  const full = useQuery({
    queryKey: [...CALL_LINE_KEY, line.messageID],
    queryFn: (context) => readFullLine(nixie, line.messageID, context.signal),
    enabled: isOpen,
    gcTime: 0,
  });

  // A different browser may have forgotten this line since the shorter preview loaded.
  useEffect(() => {
    if (full.data === null) {
      void dropLineWords(queryClient, line.messageID);
    }
  }, [full.data, line.messageID, queryClient]);

  if (full.data === null) {
    return <span className={pageStyles.muted}>— forgotten</span>;
  }

  return (
    <>
      <SpokenLine isYours={line.who === 'user'} text={full.data ?? line.text} />
      {full.isError ? (
        <p role="alert">The full line did not load. {describeRequestError(full.error)}</p>
      ) : null}
      <div className={pageStyles.actions}>
        {full.isSuccess ? null : (
          <Pressable
            kind="plain"
            size="small"
            label={full.isError ? 'Try again' : 'Read full line'}
            disabled={full.isFetching}
            onClick={() => {
              if (full.isError) {
                void full.refetch();
              } else {
                setOpen(true);
              }
            }}
          />
        )}
        {props.forget}
      </div>
    </>
  );
}

async function readFullLine(
  nixie: NixieClient,
  messageID: string,
  signal: AbortSignal,
): Promise<string | null> {
  const parts: string[] = [];
  let after: string | null = null;

  do {
    signal.throwIfAborted();

    const page: OutputOf<'threads.read'> = await runRead(nixie, 'threads.read', {
      messageID,
      ...(after === null ? {} : { after }),
    });

    const [entry] = page.entries;

    if (entry === undefined || !('messageID' in entry) || entry.text === null) {
      return null;
    }

    parts.push(entry.text);

    after = page.next;
  } while (after !== null);

  return parts.join('');
}

interface SpokenLineProps {
  readonly isYours: boolean;
  readonly text: string | null;
}

function SpokenLine(props: SpokenLineProps): ReactNode {
  return props.isYours ? (
    <MessageBubble>{props.text}</MessageBubble>
  ) : (
    <p
      className={css({
        whiteSpace: 'pre-wrap',
        textStyle: 'reply',
        _phone: { textStyle: 'replyPhone' },
      })}
    >
      {props.text}
    </p>
  );
}
