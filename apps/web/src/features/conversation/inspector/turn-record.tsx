import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import type { Turn } from '../turns/types.ts';

interface TurnRecordProps {
  readonly turn: Turn;
}

// The turn records the outcome at the time of the reply. A later approval can change the
// outcome on the tool row, but it must not change the record we copy.
export function TurnRecord(props: TurnRecordProps): ReactNode {
  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(JSON.stringify(props.turn, null, 2)),
  });

  return (
    <>
      <Pressable
        kind="plain"
        size="small"
        label="Copy turn record"
        disabled={copy.isPending}
        onClick={() => {
          copy.mutate();
        }}
      />
      {copy.isSuccess ? (
        <span role="status" className={css({ textStyle: 'note', color: 'textMuted' })}>
          Copied
        </span>
      ) : null}
      {copy.isError ? (
        <div className={css({ width: 'full', fontSize: 'sm' })}>
          <p role="alert">
            Your browser couldn’t copy the turn. Select the record below to copy it.
          </p>
          <textarea
            aria-label="Turn record"
            readOnly
            rows={8}
            value={JSON.stringify(props.turn, null, 2)}
            className={css({
              backgroundColor: 'surface',
              borderRadius: 'block',
              fontSize: 'sm',
              padding: '3',
              width: 'full',
              fontFamily: 'mono',
              color: 'text',
              resize: 'vertical',
              userSelect: 'text',
              whiteSpace: 'pre-wrap',
            })}
          />
        </div>
      ) : null}
    </>
  );
}
