import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { TEXT_SUBJECT_TYPE } from './constants.ts';
import type { ListedText } from './types.ts';

export interface TextRowProps {
  readonly text: ListedText;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// One text that arrived, as its sender wrote it.
export function TextRow(props: TextRowProps): ReactNode {
  const text = props.text;
  const from = text.from ?? "A sender nixie can't read";
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('texts.list');
  const [isForgetting, setForgetting] = useState(false);

  return (
    <li aria-label={`Text from ${from}`} className={pageStyles.row}>
      <span className={pageStyles.muted}>
        {from} · <ShownTime atMs={text.atMs} />
      </span>
      <span>
        {text.body ?? "The record of this text is damaged, so nixie can't show its words."}
      </span>
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this text"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={(mayLeaveQuotes) => {
            props.onForgotten(mayLeaveQuotes);
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.list') });
          }}
          question="Forget this text for good? nixie erases its sender and its words. Your phone provider keeps its own copy."
          shownBy="texts.list"
          subject={{ type: TEXT_SUBJECT_TYPE, id: text.textID }}
        />
      ) : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        </div>
      )}
    </li>
  );
}
