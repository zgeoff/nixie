import type { CallResult } from '@heynixie/connectors/computer';

// Whether the page never saw a value: the computer never started the call, or the guest refused
// before it filled any field. Any other end, a lost reply included, leaves it unknown, because the
// site may have taken the password.
export function isFillUnsent(result: CallResult): boolean {
  if (result.status === 'busy' || result.status === 'moving') {
    return true;
  }

  return (
    result.status === 'reply' && result.reply.kind === 'fill-refused' && !result.reply.hasFilled
  );
}
