import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import type { TranscriptRecord } from '../types.ts';

export interface RecordLineProps {
  readonly record: TranscriptRecord;
}

const words = css({
  backgroundColor: 'surface',
  fontFamily: 'mono',
  fontSize: 'xs',
  maxHeight: '96',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  padding: '2',
  whiteSpace: 'pre-wrap',
});

// One record of what the model was sent and what it answered, as the agent keeps it.
export function RecordLine(props: RecordLineProps): ReactNode {
  const record = props.record;

  return (
    <details>
      <summary className={css({ cursor: 'pointer' })}>
        Model record: {record.kind.replaceAll('-', ' ')}
      </summary>
      <pre className={words}>{JSON.stringify(record.detail, null, 2)}</pre>
      {record.text === null ? null : <pre className={words}>{record.text}</pre>}
    </details>
  );
}
