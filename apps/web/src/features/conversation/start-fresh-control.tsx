import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { runAct } from '../../system/act/run-act.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { Message } from './types.ts';

export interface StartFreshControlProps {
  readonly messages: readonly Message[];

  // the composer shows Stop, for a turn that runs or waits for its model
  readonly canStop: boolean;

  // reads the line that the press left, and settles once the page has it
  readonly onStarted: () => Promise<void>;
}

const row = css({
  borderBottomWidth: '1px',
  color: 'textMuted',
  fontSize: 'sm',
  paddingBlock: '1',
  '& > p': { marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', width: 'full' },
});

const button = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '1',
  paddingInline: '3',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

// Starts the conversation fresh, from a row of its own above the messages. The button stays off
// until the page has the line, so a second press can't leave another.
export function StartFreshControl(props: StartFreshControlProps): ReactNode {
  const nixie = useNixieClient();

  const start = useMutation({
    mutationFn: () => runAct(nixie, 'conversation.start-fresh', {}),
    onSuccess: props.onStarted,

    // By default a press made offline waits, and would start fresh below messages written since.
    networkMode: 'always',
  });

  const newest = props.messages.at(-1);
  const isFresh = newest === undefined || newest.state === 'fresh-start';

  return (
    <div className={row}>
      <p>
        <button
          className={button}
          disabled={start.isPending || isFresh || props.canStop}
          onClick={() => {
            start.mutate();
          }}
          type="button"
        >
          Start fresh
        </button>
        {start.isError ? (
          <span role="status">
            {' '}
            The fresh start did not go through. {describeCallError(start.error)}
          </span>
        ) : null}
      </p>
    </div>
  );
}
