import type { CallResult } from '@heynixie/connectors/computer';

// Whether the browser never pressed the submit control: the computer never started the call, or the
// guest refused for a reason but `failed`. Any other end leaves it unknown, because the site may
// have taken the password.
export function isFillUnsent(result: CallResult): boolean {
  if (result.status === 'busy' || result.status === 'moving') {
    return true;
  }

  return (
    result.status === 'reply' &&
    result.reply.kind === 'fill-refused' &&
    result.reply.reason !== 'failed'
  );
}
