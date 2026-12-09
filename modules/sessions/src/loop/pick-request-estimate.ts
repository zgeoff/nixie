import type { LogRecord } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import type { ModelCallUsage } from '@heynixie/wire/loop';

// The usage a request's end holds when its guest reported none: the input tokens of the
// transcript's last answered request, or 2 tokens for each 5 bytes of the request's input when the
// transcript has none, and no output tokens. Takes the transcript's records, in sequence order.
export function pickRequestEstimate(
  transcript: readonly LogRecord[],
  inputBytes: number,
): ModelCallUsage {
  const answered = transcript.findLast((record) => record.kind === 'model.message');

  const inputTokens =
    answered === undefined
      ? Math.round((inputBytes * 2) / 5)
      : countInputTokens(modelMessageCodec.decode(answered.payload).usage);

  return {
    uncachedInputTokens: inputTokens,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  };
}

function countInputTokens(usage: ModelCallUsage): number {
  return (
    usage.uncachedInputTokens +
    usage.cacheReadTokens +
    usage.cacheWrite5mTokens +
    usage.cacheWrite1hTokens
  );
}
