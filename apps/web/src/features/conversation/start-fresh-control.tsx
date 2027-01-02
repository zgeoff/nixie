import { List, Pressable, Row } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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
    <List density="compact">
      <Row
        end={
          <Pressable
            aria-describedby={hintID}
            disabled={isCatchingUp || start.isPending || isLineMissing || isFresh || props.hasTurn}
            kind="plain"
            label="Start fresh"
            onClick={() => {
              setPressedBelowID(newest?.messageID);

              start.mutate();
            }}
            size="small"
          />
        }
        facts={
          <span id={hintID}>
            Agents keep memories and skip earlier messages. You can still read them.
          </span>
        }
        title="Fresh start"
      >
        <PressError error={start.error}>The fresh start did not go through.</PressError>
        <PressWait press={press} />
      </Row>
    </List>
  );
}
