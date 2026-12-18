import type { OfferedModel, Provider } from '../types.ts';

export interface TestProfile {
  readonly provider: string;
  readonly model: string;
  readonly effort: string;
}

export interface TestProviderOptions {
  readonly id: string;
  readonly connect?: Provider<TestProfile>['connect'];
  readonly models?: readonly OfferedModel[];
}

// A provider with one model. It takes a pasted key, unless the test says how to connect.
export function buildTestProvider(options: TestProviderOptions): Provider<TestProfile> {
  const models = options.models ?? [
    {
      id: 'pear-1',
      name: 'Pear 1',
      contextWindow: 100_000,
      efforts: ['medium', 'high'],
      prices: { input: 2, output: 10 },
    },
  ];

  return {
    id: options.id,
    name: `The ${options.id}`,
    connect: options.connect ?? {
      kind: 'paste',
      asks: 'a key from the test.',
      sites: {
        origins: [`https://${options.id}.test`],
        methods: ['POST'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
    },
    models,
    buildProfile: (model, effort) => ({ provider: options.id, model, effort }),
    price: (model, usage) => {
      const prices = models.find((candidate) => candidate.id === model)?.prices ?? null;

      return prices === null
        ? null
        : (usage.inputTokens * prices.input + usage.outputTokens * prices.output) / 1_000_000;
    },
  };
}
