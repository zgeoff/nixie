import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { Message } from './types.ts';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface StartFreshControlProps {
  readonly threadID: string;

  // whether the thread's agents are known, which the button waits for
  readonly isShown: boolean;
  readonly messages: readonly Message[];

  // a turn runs or waits for its model
  readonly hasTurn: boolean;

  // reads the line that the press left, and settles once the read ends
  readonly onStarted: () => Promise<void>;
}

const row = css({
  alignItems: 'center',
  display: 'grid',
  gap: '3',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  textStyle: 'note',
  color: 'text.muted',
});

// Starts the thread fresh, from a row of its own above the messages. After a press that went
// through, the button stays off until the page shows a newer message, even when the read that should
// bring the line fails, so a second press can't leave another line.
export function StartFreshControl(props: StartFreshControlProps): ReactNode {
  const hintID = useId();
  const newest = props.messages.at(-1);
  const press = usePress('conversation.start-fresh', newest?.messageID);
  const isCatchingUp = useConversationCatchingUp();
  const [pressedBelowID, setPressedBelowID] = useState<string>();

  const start = useMutation({
    mutationFn: () => runOperation(press, { threadID: props.threadID }),
    onSuccess: props.onStarted,
  });

  const isFresh = newest === undefined || newest.state === 'fresh-start';
  const isLineMissing = start.isSuccess && pressedBelowID === newest?.messageID;

  if (!props.isShown) {
    return null;
  }

  return (
    <div>
      <div className={row}>
        <p id={hintID}>Agents keep memories and skip earlier messages. You can still read them.</p>
        <Pressable
          aria-describedby={hintID}
          label="Start fresh"
          kind="plain"
          size="small"
          disabled={isCatchingUp || start.isPending || isLineMissing || isFresh || props.hasTurn}
          onClick={() => {
            setPressedBelowID(newest?.messageID);

            start.mutate();
          }}
        />
      </div>
      {start.isError ? (
        <span role="status">
          {describePressError('The fresh start did not go through.', start.error)}
        </span>
      ) : null}
      <PressWait press={press} />
    </div>
  );
}
