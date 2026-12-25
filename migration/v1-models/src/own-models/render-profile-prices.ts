import { isRecord } from '@zgeoff/std';

// What a profile of v1's asked for a million tokens, with every rate that it wrote, so the user can
// type them in without opening v1's config.
export function renderProfilePrices(
  profileID: string,
  profile: Readonly<Record<string, unknown>>,
): string {
  const prices = profile['prices'];
  const pin = profile['provider_pin'];
  const name = pin === undefined ? profileID : `${profileID} (pinned)`;

  if (!isRecord(prices)) {
    return `${name}: no price`;
  }

  const long = prices['long_prompt'];

  const longText = isRecord(long)
    ? `; past ${renderNumber(long['over_tokens'])} tokens, ${renderRates(long)}`
    : '';

  return `${name}: ${renderRates(prices)}${longText}`;
}

// A misplaced key could sit in any field, so only a number is repeated.
function renderNumber(value: unknown): string {
  return typeof value === 'number' ? String(value) : '(not a number)';
}

const RATES = [
  ['input', 'in'],
  ['output', 'out'],
  ['cached_input', 'read from the cache'],
  ['cache_write', 'written to the cache'],
  ['cache_write_1h', 'written to the cache for an hour'],
] as const;

function renderRates(rates: Readonly<Record<string, unknown>>): string {
  return RATES.filter(([name]) => rates[name] !== undefined)
    .map(([name, label]) => `$${renderNumber(rates[name])} ${label}`)
    .join(', ');
}
