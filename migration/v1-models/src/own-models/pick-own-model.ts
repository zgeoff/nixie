import { isRecord } from '@zgeoff/std';
import { MOST_PICTURE_BYTES } from './constants.ts';
import { hasOnePrice } from './has-one-price.ts';

// What v1 let a request carry when a profile set no number.
const V1_PICTURES: Readonly<Record<string, unknown>> = { count: 100, bytes: MOST_PICTURE_BYTES };

// What v1's profiles of one model say of it, as models.set-model takes it. The efforts are the ones
// that v1 used, because its config names no others.
export function pickOwnModel(
  profiles: readonly [Readonly<Record<string, unknown>>, ...Readonly<Record<string, unknown>>[]],
): Readonly<Record<string, unknown>> {
  const windows = profiles.map((profile) => Number(profile['context_window']));

  const prices = hasOnePrice(profiles)
    ? profiles.map((profile) => pickPrices(profile)).find((each) => each !== null)
    : null;

  const pictures = profiles.map((profile) =>
    isRecord(profile['images']) ? profile['images'] : V1_PICTURES,
  );

  return {
    contextWindow: Math.max(...windows),
    efforts: [...new Set(profiles.map((profile) => profile['effort']))],
    ...(prices === null || prices === undefined ? {} : { prices: toPrices(prices) }),
    pictures: {
      count: Math.min(...pictures.map((each) => Number(each['count']))),
      bytes: Math.min(MOST_PICTURE_BYTES, ...pictures.map((each) => Number(each['bytes']))),
    },

    // v1 turned it off for a pinned profile, as nixie does for a pinned choice.
    canLoadTools: profiles.every(
      (profile) => profile['tool_search'] !== false || profile['provider_pin'] !== undefined,
    ),
  };
}

function pickPrices(
  profile: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | null {
  return isRecord(profile['prices']) ? profile['prices'] : null;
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
