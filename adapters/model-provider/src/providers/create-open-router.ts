import type { ListedModel, PictureLimits } from '../types.ts';
import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { readListedModels } from './read-listed-models.ts';
import type { ModelSource, PastedKey } from './types.ts';

// What the distribution knows better than the list about one model.
interface ModelAdjustment {
  readonly pictures?: PictureLimits | null;
  readonly canLoadTools?: boolean;
}

interface OpenRouterOptions {
  // By the model's ID.
  readonly adjust?: Readonly<Record<string, ModelAdjustment>>;
}

const ROUTE = {
  api: 'anthropic-messages',
  baseURL: 'https://openrouter.ai/api',
  credential: { kind: 'openrouter_key' },
} as const;

// Every model goes through OpenRouter's Messages API.
export function createOpenRouter(options: OpenRouterOptions = {}): ModelSource<PastedKey> {
  const adjust = options.adjust ?? {};

  return buildProvider<PastedKey>({
    id: 'openrouter',
    name: 'OpenRouter',
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: "Paste an API key. Make one in OpenRouter's settings, under Keys.",
    },
    models: toAdjusted(readListedModels('openrouter'), adjust),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
    pickCredential: (choice) => ({
      kind: 'openrouter_key',
      ...(choice.upstream === undefined ? {} : { upstream: choice.upstream }),
    }),
    canPinUpstream: true,
  });
}

// With this much, in base64, a request takes most of the memory of the sandbox it is sent from.
const MAX_PICTURE_MIB = 24;

function toAdjusted(
  models: readonly ListedModel[],
  adjust: Readonly<Record<string, ModelAdjustment>>,
): readonly ListedModel[] {
  for (const [id, change] of Object.entries(adjust)) {
    if (!models.some((model) => model.id === id)) {
      throw new Error(`createOpenRouter adjusts ${id}, which OpenRouter's list doesn't hold`);
    }

    if ((change.pictures?.bytes ?? 0) > MAX_PICTURE_MIB * 1024 * 1024) {
      throw new Error(
        `createOpenRouter adjusts ${id}: set pictures.bytes to ${String(MAX_PICTURE_MIB * 1024 * 1024)} (${String(MAX_PICTURE_MIB)} MiB) at most`,
      );
    }
  }

  return models.map((model) => ({ ...model, ...adjust[model.id] }));
}
