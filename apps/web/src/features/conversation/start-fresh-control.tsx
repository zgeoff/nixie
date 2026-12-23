import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import type { Message } from './types.ts';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface StartFreshControlProps {
  readonly messages: readonly Message[];

  // the composer shows Stop, for a turn that runs or waits for its model
  readonly canStop: boolean;

  // reads the line that the press left, and settles once the read ends
  readonly onStarted: () => Promise<void>;
}

const row = css({
  borderBottomWidth: '1px',
  fontSize: 'sm',
  paddingBlock: '1',

  // The button stands at the right end, away from the one that pauses nixie, because a press of it
  // can't be undone.
  '& > p': {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'row-reverse',
    gap: '3',
    marginInline: 'auto',
    maxWidth: '3xl',
    paddingInline: '4',
    width: 'full',
  },
});

const button = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  flexShrink: '0',
  paddingBlock: '1',
  paddingInline: '3',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

// Starts the conversation fresh, from a row of its own above the messages. After a press that went
// through, the button stays off until the page shows a newer message, even when the read that should
// bring the line fails, so a second press can't leave another line.
export function StartFreshControl(props: StartFreshControlProps): ReactNode {
  const press = usePress('conversation.start-fresh');
  const isCatchingUp = useConversationCatchingUp();
  const [pressedBelowID, setPressedBelowID] = useState<string>();

  const start = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: props.onStarted,

    // By default a press made offline waits, and would start fresh below messages written since.
    networkMode: 'always',
  });

  const newest = props.messages.at(-1);
  const isFresh = newest === undefined || newest.state === 'fresh-start';
  const isLineMissing = start.isSuccess && pressedBelowID === newest?.messageID;

  return (
    <div className={row}>
      <p>
        <button
          className={button}
          disabled={isCatchingUp || start.isPending || isLineMissing || isFresh || props.canStop}
          onClick={() => {
            setPressedBelowID(newest?.messageID);

            start.mutate();
          }}
          type="button"
        >
          Start fresh
        </button>
        {start.isError ? (
          <span role="status">
            The fresh start did not go through. {describeCallError(start.error)}
          </span>
        ) : null}
      </p>
      <PressWait state={press.state} />
    </div>
  );
}
