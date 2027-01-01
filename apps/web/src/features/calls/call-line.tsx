import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { MessageForgetControl } from '../../system/forget/message-forget-control.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';

export interface CallLineProps {
  readonly messageID: string;
  readonly isYours: boolean;
  readonly atMs: number;

  // null once it was forgotten
  readonly text: string | null;
}

// One thing that was said on a call, which you can forget by itself.
export function CallLine(props: CallLineProps): ReactNode {
  const queryClient = useQueryClient();

  // set by a forget on this page, which the next read can come after
  const [isForgottenHere, setForgottenHere] = useState(false);

  return (
    <li className={pageStyles.row}>
      <span className={pageStyles.muted}>
        {props.isYours ? 'You' : 'nixie'} · <ShownTime atMs={props.atMs} />
      </span>
      {props.text === null || isForgottenHere ? (
        <span className={pageStyles.muted}>— forgotten</span>
      ) : (
        <div>
          <span>{props.text}</span>
          <MessageForgetControl
            call={{
              operation: 'kernel.forget',
              input: { subject: { type: MESSAGE_SUBJECT_TYPE, id: props.messageID } },
            }}
            messageID={props.messageID}
            noun="line"
            onForgotten={() => {
              setForgottenHere(true);
              void readAgain(queryClient, buildOperationKey('threads.read'));
            }}
            shownBy="threads.read"
          />
        </div>
      )}
      {isForgottenHere ? <AfterForgetLines /> : null}
    </li>
  );
}
