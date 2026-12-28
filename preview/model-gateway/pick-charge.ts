import type { Prices } from './parse-config.ts';
import type { ReadUsage } from './read-usage.ts';

// A cut Messages stream has final input counts after message_start. Its output can still reach max_tokens.
export function pickCharge(
  prices: Prices,
  usage: ReadUsage,
  whole: boolean,
  bound: { bytes: number; output: number } | null,
): number | null {
  const counts = usage.counts;
  const total = counts === null ? 0 : counts.input + counts.short + counts.hour + counts.read;
  const long = prices.long_prompt;
  const rates = total > long.over_tokens ? long : prices;

  const input =
    counts === null
      ? 0
      : counts.input * rates.input +
        counts.short * rates.cache_write +
        counts.hour * rates.cache_write_1h +
        counts.read * rates.cached_input;

  if (counts !== null && whole && usage.isFinal) {
    return (input + counts.output * rates.output) / 1e6;
  }

  if (!bound) {
    return null;
  }

  const highest = Math.max(
    ...[prices, long].flatMap((rate) => [
      rate.input,
      rate.cached_input,
      rate.cache_write,
      rate.cache_write_1h,
    ]),
  );

  // Allow for provider framing and tool instructions in addition to the request bytes.
  return (
    (counts !== null && usage.hasInput ? input : Math.max(total, bound.bytes + 4096) * highest) /
      1e6 +
    (bound.output * Math.max(prices.output, long.output)) / 1e6
  );
}
