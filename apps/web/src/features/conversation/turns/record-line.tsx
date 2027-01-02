import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID } from '../../../system/types.ts';
import type { TranscriptRecord } from '../types.ts';

export interface RecordLineProps {
  readonly record: TranscriptRecord;
  readonly threadID?: InboxID | undefined;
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
  const modules = useWebModules();
  const requestID = record.kind === 'request-started' ? record.detail['requestID'] : null;

  return (
    <>
      <details>
        <summary className={css({ cursor: 'pointer' })}>
          Model record: {record.kind.replaceAll('-', ' ')}
        </summary>
        <pre className={words}>{JSON.stringify(record.detail, null, 2)}</pre>
        {record.text === null ? null : <pre className={words}>{record.text}</pre>}
      </details>
      {typeof requestID === 'string'
        ? modules.map((module) =>
            module.ModelRequest === undefined ? null : (
              <module.ModelRequest
                atMs={record.atMs}
                key={module.name}
                requestID={requestID}
                threadID={props.threadID ?? CONVERSATION_THREAD_ID}
              />
            ),
          )
        : null}
    </>
  );
}
