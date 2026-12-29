import type { ProbeResult } from '@heynixie/kernel';
import type { DoneReply, SentReply } from './types.ts';

// What the answer of a check says of a lost call. Words or data mean that the call arrived, and an empty
// answer that it didn't. One of pictures alone, or of parts that nixie can't read, proves nothing.
export function pickCheckResult(reply: DoneReply, hasOutputForm: boolean): ProbeResult<SentReply> {
  if (!reply.isBlank) {
    if (hasOutputForm && reply.data === undefined) {
      return { kind: 'unknown' };
    }

    // The answer of another tool rarely fits the form that this one lists.
    const sent = hasOutputForm
      ? null
      : {
          text: reply.data === undefined ? reply.text : JSON.stringify(reply.data),
          staged: [],
        };

    return { kind: 'landed', sent };
  }

  return reply.pictures.length + reply.leftOut === 0 ? { kind: 'missing' } : { kind: 'unknown' };
}
