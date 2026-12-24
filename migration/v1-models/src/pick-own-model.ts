import { isRecord } from '@zgeoff/std';

// What v1 let a request carry when a profile set no number.
const V1_PICTURES = { count: 100, bytes: 25_165_824 };

// What v1's profiles of one model say of it, as models.set-model takes it. The efforts are the ones
// that v1 used, because its config names no others.
export function pickOwnModel(
  profiles: readonly [Readonly<Record<string, unknown>>, ...Readonly<Record<string, unknown>>[]],
): Readonly<Record<string, unknown>> {
  const [first] = profiles;
  const windows = profiles.map((profile) => Number(profile['context_window']));
  const prices = profiles.map((profile) => profile['prices']).find((each) => isRecord(each));

  return {
    contextWindow: Math.max(...windows),
    efforts: [...new Set(profiles.map((profile) => profile['effort']))],
    ...(prices === undefined ? {} : { prices: toPrices(prices) }),
    pictures: isRecord(first['images']) ? first['images'] : V1_PICTURES,
    canLoadTools: first['tool_search'] ?? first['provider_pin'] === undefined,
  };
}

function toPrices(prices: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const longPrompt = prices['long_prompt'];

  return {
    ...toRates(prices),
    ...(isRecord(longPrompt)
      ? { longPrompt: { ...toRates(longPrompt), overTokens: longPrompt['over_tokens'] } }
      : {}),
  };
}

const RATE_NAMES = [
  ['input', 'input'],
  ['output', 'output'],
  ['cached_input', 'cachedInput'],
  ['cache_write', 'cacheWrite'],
  ['cache_write_1h', 'cacheWrite1h'],
] as const;

function toRates(rates: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    RATE_NAMES.filter(([name]) => rates[name] !== undefined).map(([name, own]) => [
      own,
      rates[name],
    ]),
  );
}
