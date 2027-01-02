import { css } from '@heynixie/design-system/css';
import type { Turn } from '../turns/types.ts';

interface TurnRecordProps {
  readonly turn: Turn;
}

export function TurnRecord(props: TurnRecordProps) {
  return (
    <textarea
      aria-label="Turn record"
      readOnly
      rows={18}
      value={JSON.stringify(props.turn, null, 2)}
      className={css({
        backgroundColor: 'bg.slip',
        borderRadius: 'panelField',
        borderWidth: '0',
        fontSize: 'sm',
        padding: '3',
        width: 'full',
        fontFamily: 'mono',
        color: 'text',
        resize: 'vertical',
        userSelect: 'text',
        whiteSpace: 'pre-wrap',
        height: 'min(48dvh, 30rem)',
        maxHeight: 'full',
      })}
    />
  );
}
