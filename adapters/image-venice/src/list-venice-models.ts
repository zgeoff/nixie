import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import type { DrawContext } from './types.ts';
import { VENICE_MODELS } from './venice-models.ts';

const price = z.object({ usd: z.number().nonnegative().max(100) });

const constraints = z.object({
  promptCharacterLimit: z.int().positive().optional(),
  maxInputImages: z.int().positive().optional(),
  combineImages: z.boolean().optional(),
  aspectRatios: z.array(z.string()).optional(),
  resolutions: z.array(z.string()).optional(),
  defaultResolution: z.string().optional(),
});

const inputs = z.object({ included: z.int().nonnegative(), additional: price });

const pricing = z.object({
  resolutions: z.record(z.string(), price).optional(),
  generation: price.optional(),
  inpaint: price.optional(),
  inputImages: inputs.optional(),
});

const specification = z.object({
  offline: z.boolean().optional(),
  constraints,
  pricing: pricing.optional(),
});

const item = z.object({
  id: z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/u),
  type: z.enum(['image', 'inpaint']),
  model_spec: specification,
});

const catalogue = z.object({ data: z.array(z.unknown()) });
const kind = z.object({ type: z.string() });

// With a key Venice lists the models and prices for that account.
export async function listVeniceModels(context: DrawContext) {
  const response = await context.network.fetch('https://api.venice.ai/api/v1/models?type=all', {
    secret: context.secret,
    signal: context.signal,
    maxBytes: 4 * 1024 * 1024,
  });

  if (!response.ok) {
    // An unread body keeps the request in flight. A close that fails must not hide the status.
    await toSettledResult(Promise.resolve(response.body?.cancel()));

    return { status: response.status };
  }

  const body: unknown = await response.json();

  const rows = catalogue.parse(body).data;
  const models = [];

  for (const row of rows) {
    const type = kind.parse(row).type;

    if (type !== 'image' && type !== 'inpaint') {
      continue;
    }

    const entry = item.parse(row);

    if (entry.id !== 'bria-bg-remover' && entry.model_spec.offline !== true) {
      models.push(buildModel(entry));
    }
  }

  return models;
}

function buildModel(entry: z.infer<typeof item>) {
  const saved = VENICE_MODELS.find((candidate) => candidate.model === entry.id);
  const edit = entry.type === 'inpaint';
  const limits = entry.model_spec.constraints;
  const prices = entry.model_spec.pricing ?? {};
  const extra = prices.inputImages?.additional.usd ?? saved?.extraReference ?? 0;
  const included = Math.max(0, (prices.inputImages?.included ?? 1) - 1);
  const source = edit && prices.inputImages?.included === 0 ? extra : 0;

  const dollarsFor = (tier: string) => {
    const rate =
      prices.resolutions?.[tier]?.usd ?? (edit ? prices.inpaint : prices.generation)?.usd;

    if (rate !== undefined) {
      return rate + source;
    }

    return (
      saved?.resolutions[tier] ??
      (tier === (limits.defaultResolution ?? '1K') ? (saved?.dollars['1024x1024'] ?? null) : null)
    );
  };

  const dollars = dollarsFor(limits.defaultResolution ?? '1K');
  const canvas = limits.aspectRatios === undefined;

  const aspectRatios = limits.aspectRatios?.filter((value) => value !== 'auto') ?? [
    '1:1',
    '3:2',
    '2:3',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
  ];

  const maxInputs = limits.combineImages === false ? 1 : (limits.maxInputImages ?? 3);

  return {
    model: entry.id,
    name: saved?.name ?? entry.id,
    description: saved?.description ?? '',
    generate: !edit,
    edit,
    maxReferences: edit ? Math.min(4, maxInputs - 1) : 0,
    aspectRatios,
    canvas,
    resolutions: Object.fromEntries(
      (limits.resolutions ?? []).map((tier) => [tier, dollarsFor(tier)]),
    ),
    dollars: { '1024x1024': dollars, '1536x1024': dollars, '1024x1536': dollars },
    ...(limits.promptCharacterLimit === undefined
      ? {}
      : { promptLimit: limits.promptCharacterLimit }),
    ...(included > 0 ? { includedReferences: included } : {}),
    ...(edit && extra > 0 ? { extraReference: extra } : {}),
  };
}
