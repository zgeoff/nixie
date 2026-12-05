import type { CallToolResult } from '@modelcontextprotocol/server';
import invariant from 'tiny-invariant';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import type { CallRecorder } from './make-call-recorder';

// A refusal is nixie's own sentence, so it reaches the model as plain error text.
export async function writeRefusedCall(
  recorder: CallRecorder,
  refusal: string,
): Promise<CallToolResult> {
  const written = await recorder.writeCall(null, () =>
    buildMessage('error', refusal, { source: 'owner_data' }),
  );

  invariant(written.result, 'a refused call writes its result with its call');

  return toCallToolResult(written.result.settled);
}
