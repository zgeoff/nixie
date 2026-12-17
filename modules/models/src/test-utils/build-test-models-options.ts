import type { ModelsOptions, Parsed } from '../types.ts';

export interface TestProfile {
  readonly api: string;
  readonly baseURL: string;
  readonly model: string;
  readonly credential: { readonly kind: string };
  readonly effort: string;
  readonly cacheLifetime: 'short' | 'long';
}

export interface TestPrices {
  readonly input: number;
  readonly output: number;
}

// Stand-ins for the provider's rules, small enough to read in a test: an effort outside the list,
// or a price that isn't a number of 0 or more, is refused, and a pricer prices only its own model.
export function buildTestModelsOptions(
  bootstrap: ModelsOptions<TestProfile, TestPrices>['bootstrap'],
): ModelsOptions<TestProfile, TestPrices> {
  return {
    bootstrap,
    parseProfile: parseTestProfile,
    parsePrices: parseTestPrices,
    makePricer: (profile, prices) =>
      prices === null
        ? null
        : (usage, source) =>
            source.model === profile.model
              ? (usage.inputTokens * prices.input + usage.outputTokens * prices.output) / 1_000_000
              : null,
  };
}

const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh']);

function parseTestProfile(input: unknown): Parsed<TestProfile> {
  if (typeof input !== 'object' || input === null) {
    return { kind: 'invalid', issue: 'pass the profile as an object' };
  }

  const fields = new Map<string, unknown>(Object.entries(input));

  const effort = fields.get('effort');
  const cacheLifetime = fields.get('cacheLifetime') ?? 'short';

  if (typeof effort !== 'string' || !EFFORTS.has(effort)) {
    return { kind: 'invalid', issue: 'set effort to low, medium, high or xhigh' };
  }

  if (cacheLifetime !== 'short' && cacheLifetime !== 'long') {
    return { kind: 'invalid', issue: 'set cacheLifetime to short or long' };
  }

  return {
    kind: 'valid',
    value: {
      api: String(fields.get('api')),
      baseURL: String(fields.get('baseURL')),
      model: String(fields.get('model')),
      credential: { kind: String(fields.get('credential')) },
      effort,
      cacheLifetime,
    },
  };
}

function parseTestPrices(input: unknown): Parsed<TestPrices> {
  if (typeof input !== 'object' || input === null) {
    return { kind: 'invalid', issue: 'pass the prices as an object' };
  }

  const fields = new Map<string, unknown>(Object.entries(input));

  const inputPrice = fields.get('input');
  const output = fields.get('output');

  if (typeof inputPrice !== 'number' || inputPrice < 0) {
    return {
      kind: 'invalid',
      issue: 'set input to a price of 0 or more dollars per million tokens',
    };
  }

  if (typeof output !== 'number' || output < 0) {
    return {
      kind: 'invalid',
      issue: 'set output to a price of 0 or more dollars per million tokens',
    };
  }

  return { kind: 'valid', value: { input: inputPrice, output } };
}
