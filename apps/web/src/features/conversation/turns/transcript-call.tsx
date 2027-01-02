import { Loading, Note } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { RecordedTool } from '../../../system/activity/action-contents.tsx';
import {
  formatToolInput,
  formatToolResult,
} from '../../../system/activity/format-action-contents.ts';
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
    meta: { hidesOldOnFailure: true },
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

  const problem = <ReadProblem read={read}>The call did not load.</ReadProblem>;

  if (records === undefined || isShort) {
    return read.isError ? problem : <Loading>Loading…</Loading>;
  }

  const call = findTranscriptCall(records, props.turn, props.index);
  const input = parsePart(call?.input.text, 'input');
  const result = parsePart(call?.result?.text, 'text');

  if (call === null || input === undefined || typeof result !== 'string') {
    return read.isError ? problem : <Note>The full call isn’t available.</Note>;
  }

  return (
    <>
      {problem}
      <RecordedTool
        name={call.name}
        input={formatToolInput(input)}
        result={formatToolResult(result)}
      />
    </>
  );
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
