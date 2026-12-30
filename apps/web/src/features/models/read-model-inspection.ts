import { runRead } from '../../system/act/run-read.ts';
import type {
  InspectionSelection,
  ReadInspectedInput,
} from '../../system/timeline/inspection/types.ts';
import type { NixieClient } from '../../system/types.ts';

export function readModelInspection(
  nixie: NixieClient,
  selection: InspectionSelection,
  signal: AbortSignal,
): ReturnType<ReadInspectedInput> {
  return selection.kind === 'reply'
    ? runRead(nixie, 'models.inspect-reply', { messageID: selection.messageID }, { signal })
    : runRead(
        nixie,
        'models.inspect-request',
        {
          turnID: selection.turnID,
          requestID: selection.requestID,
        },
        { signal },
      );
}
