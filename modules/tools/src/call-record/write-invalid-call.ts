import type { CallToolResult } from '@modelcontextprotocol/server';
import invariant from 'tiny-invariant';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import type { CallRecorder } from './make-call-recorder';

export async function writeInvalidCall(
  recorder: CallRecorder,
  errors: string,
): Promise<CallToolResult> {
  // the errors repeat the input's own keys, which the model chose
  const written = await recorder.writeCall(null, () =>
    buildMessage('invalid', errors, { source: 'untrusted' }),
  );

  invariant(written.result, 'an invalid call writes its result with its call');

  return toCallToolResult(written.result.settled);
}
