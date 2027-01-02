import { Loading, Note } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { RecordedTool } from '../../../system/activity/action-contents.tsx';
import {
  formatToolInput,
  formatToolResult,
} from '../../../system/activity/format-action-contents.ts';
import type { InboxID } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { findTranscriptCall } from './find-transcript-call.ts';
import type { Turn } from './types.ts';
import { useTurnTranscript } from './use-turn-transcript.ts';

interface TranscriptCallProps {
  readonly inboxID: InboxID;
  readonly turn: Turn;
  readonly index: number;
}

export function TranscriptCall(props: TranscriptCallProps): ReactNode {
  const transcript = useTurnTranscript({ inboxID: props.inboxID, turn: props.turn });
  const read = transcript.read;
  const isShort = transcript.isShort;
  const records = read.isFetchedAfterMount ? read.data : undefined;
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
