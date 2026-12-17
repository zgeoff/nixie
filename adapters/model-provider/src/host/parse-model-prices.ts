import { isRecord } from '@zgeoff/std';
import type { ModelPrices, PriceRates } from '../types.ts';

export type ParsedPrices =
  | { readonly kind: 'valid'; readonly prices: ModelPrices }
  | { readonly kind: 'invalid'; readonly issue: string };

// Reads a price table in dollars per million tokens, with snake_case fields as an operator writes
// them. Each refusal names the field, and never repeats a value.
export function parseModelPrices(input: unknown): ParsedPrices {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'pass the prices as an object' };
  }

  const rates = parseRates(input, '', ['long_prompt']);

  if (typeof rates === 'string') {
    return { kind: 'invalid', issue: rates };
  }

  const longPrompt = input['long_prompt'];

  if (longPrompt === undefined) {
    return { kind: 'valid', prices: rates };
  }

  if (!isRecord(longPrompt)) {
    return { kind: 'invalid', issue: 'set long_prompt to an object of rates, or leave it out' };
  }

  const longRates = parseRates(longPrompt, 'long_prompt.', ['over_tokens']);

  if (typeof longRates === 'string') {
    return { kind: 'invalid', issue: longRates };
  }

  const overTokens = longPrompt['over_tokens'];

  if (typeof overTokens !== 'number' || !Number.isSafeInteger(overTokens) || overTokens <= 0) {
    return {
      kind: 'invalid',
      issue: 'set long_prompt.over_tokens to the prompt length in whole tokens above 0',
    };
  }

  return { kind: 'valid', prices: { ...rates, longPrompt: { ...longRates, overTokens } } };
}

const RATE_FIELDS = ['input', 'cache_write', 'cache_write_1h', 'cached_input', 'output'] as const;

function parseRates(
  input: Readonly<Record<string, unknown>>,
  prefix: string,
  extraFields: readonly string[],
): PriceRates | string {
  const unknownField = Object.keys(input).find(
    (key) => !RATE_FIELDS.some((field) => field === key) && !extraFields.includes(key),
  );

  if (unknownField !== undefined) {
    return `remove ${prefix}${unknownField}: the prices take ${[...RATE_FIELDS, ...extraFields].join(', ')}`;
  }

  const [inputPrice, cacheWrite, cacheWrite1h, cachedInput, output] = RATE_FIELDS.map(
    (field) => input[field],
  );

  if (
    !isPrice(inputPrice) ||
    !isPrice(cacheWrite) ||
    !isPrice(cacheWrite1h) ||
    !isPrice(cachedInput) ||
    !isPrice(output)
  ) {
    const missing = RATE_FIELDS.find((field) => !isPrice(input[field]));

    return `set ${prefix}${String(missing)} to a price of 0 or more dollars per million tokens`;
  }

  return { input: inputPrice, cacheWrite, cacheWrite1h, cachedInput, output };
}

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
