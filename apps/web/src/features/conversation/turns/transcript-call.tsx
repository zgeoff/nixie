import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { RecordedTool } from '../../../system/activity/action-contents.tsx';
import { TextAction } from '../../../system/design/text-action/text-action.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import type { InboxID } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { findTranscriptCall } from './find-transcript-call.ts';
import { isTranscriptShort } from './is-transcript-short.ts';
import type { Turn } from './types.ts';

interface TranscriptCallProps {
  readonly inboxID: InboxID;
  readonly turn: Turn;
  readonly index: number;
}

export function TranscriptCall(props: TranscriptCallProps): ReactNode {
  const nixie = useNixieClient();
  const [limit, setLimit] = useState(200);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'agent.transcript', { threadID: props.inboxID, limit }),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  const records = read.isFetchedAfterMount ? read.data : undefined;

  const isShort =
    records !== undefined &&
    isTranscriptShort(records, limit, props.turn.startedAtMs) &&
    !records.some((entry) => entry.turnID === props.turn.turnID && entry.kind === 'input');

  useEffect(() => {
    if (isShort && !read.isError) {
      setLimit(limit * 2);
    }
  }, [isShort, limit, read.isError]);

  if (read.isError) {
    return (
      <div role="alert">
        <p>{describeRequestError(read.error)}</p>
        <TextAction
          size="detail"
          onClick={() => {
            void read.refetch();
          }}
        >
          Try again
        </TextAction>
      </div>
    );
  }

  if (records === undefined || isShort) {
    return <p role="status">Loading…</p>;
  }

  const call = findTranscriptCall(records, props.turn, props.index);
  const input = parsePart(call?.input.text, 'input');
  const result = parsePart(call?.result?.text, 'text');

  if (call === null || input === undefined || typeof result !== 'string') {
    return <p>The full call isn’t available.</p>;
  }

  return <RecordedTool name={call.name} input={input} result={result} />;
}

function parsePart(text: string | null | undefined, key: string): unknown {
  if (text === undefined || text === null) {
    return undefined;
  }

  try {
    const value: unknown = JSON.parse(text);

    return pickField(value, key);
  } catch {
    return undefined;
  }
}
