import type { OfferedModel, Provider } from '../types.ts';

export interface TestProfile {
  readonly provider: string;

  // The window of the user's own entry for the model.
  readonly addedWindow?: number;
  readonly model: string;
  readonly effort: string;
}

interface TestProviderOptions {
  readonly id: string;
  readonly connect?: Provider<TestProfile>['connect'];
  readonly models?: readonly OfferedModel[];
  readonly efforts?: readonly string[];
  readonly origin?: string;
  readonly canPinUpstream?: true;
  readonly isPlan?: true;
}

// A provider with one model, pear-1. It takes a pasted key, unless the test says how it connects.
export function buildTestProvider(options: TestProviderOptions): Provider<TestProfile> {
  const origin = options.origin ?? `https://${options.id}.test`;

  const models = options.models ?? [
    {
      id: 'pear-1',
      name: 'Pear 1',
      contextWindow: 100_000,
      efforts: options.efforts ?? ['medium', 'high'],
      prices: { input: 2, output: 10 },
    },
  ];

  return {
    id: options.id,
    name: `The ${options.id}`,
    connect: options.connect ?? {
      kind: 'paste',
      asks: 'Paste a key from the test.',
      credentialName: 'garden key',
      sites: {
        origins: [origin],
        methods: ['POST'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
    },
    reaches: { origin },
    models,
    pricesFrom: '2027-03-01',
    ...(options.canPinUpstream === undefined ? {} : { canPinUpstream: true }),
    ...(options.isPlan === undefined ? {} : { isPlan: true }),
    buildProfile: (choice, added) => ({
      provider: options.id,
      model: choice.model,
      effort: choice.effort,
      ...(added === undefined ? {} : { addedWindow: added.contextWindow }),
    }),
    findPrice: (model, usage, added) => {
      const listed = models.find((candidate) => candidate.id === model)?.prices ?? null;
      const prices = added === undefined ? listed : (added.prices ?? null);

      return prices === null
        ? null
        : (usage.inputTokens * prices.input + usage.outputTokens * prices.output) / 1_000_000;
    },
  };
}
