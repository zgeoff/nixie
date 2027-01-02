import { z } from 'zod';
import { listVeniceModels } from './list-venice-models.ts';
import { parseJSON } from './parse-json.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import type { DrawRequest, ImageProvider } from './types.ts';
import { VENICE_MODELS } from './venice-models.ts';

const HOST = 'api.venice.ai';
const PATH = '/api/v1/image';

const failure = z.object({
  credits_refunded: z.boolean().optional(),
  error: z.string().optional(),
});

// Venice returns the picture itself on both edit routes and when return_binary is set.
export function createVeniceImages() {
  return {
    id: 'venice',
    name: 'Venice',
    host: HOST,
    models: VENICE_MODELS,
    listModels: listVeniceModels,
    takes: { source: false, references: false },
    keySites: {
      origins: [`https://${HOST}`],
      paths: [PATH, '/api/v1/models'],
      methods: ['POST', 'GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    draw: async (request, context) => {
      const { route, ...sent } = buildRequest(request);

      const response = await context.network.fetch(`https://${HOST}${PATH}/${route}`, {
        method: 'POST',

        // A 4K RGBA PNG can exceed the network default before the library fits it to 8 MiB.
        maxBytes: 96 * 1024 * 1024,
        ...sent,
        secret: context.secret,
        signal: context.signal,
      });

      if (response.ok) {
        if (response.headers.get('content-type')?.startsWith('image/') === true) {
          const bytes = await response.bytes();

          return { kind: 'image', bytes };
        }

        await response.body?.cancel();

        return { kind: 'failed', message: 'Venice returned no picture.', isBilled: true };
      }

      const body = await response.text();

      const detail = failure.safeParse(parseJSON(body)).data;
      const message = detail?.error ?? `Venice answered ${String(response.status)}.`;

      if (response.status === 401) {
        await context.noteKeyRefused?.();

        return { kind: 'refused', message, isBilled: false };
      }

      if (response.status === 429) {
        return { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(response.headers), message };
      }

      if (detail?.credits_refunded !== undefined) {
        return { kind: 'refused', message, isBilled: !detail.credits_refunded };
      }

      return { kind: 'failed', message, isBilled: response.status >= 500 };
    },
  } satisfies ImageProvider;
}

const RATIOS = { '1024x1024': '1:1', '1536x1024': '3:2', '1024x1536': '2:3' } as const;

const CANVASES: Readonly<Record<string, { width: number; height: number }>> = {
  '1:1': { width: 1024, height: 1024 },
  '3:2': { width: 1152, height: 768 },
  '2:3': { width: 768, height: 1152 },
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '4:3': { width: 1152, height: 864 },
  '3:4': { width: 864, height: 1152 },
};

// https://docs.venice.ai/guides/media/image-editing
function buildRequest(request: DrawRequest) {
  const pictures = [...(request.source === null ? [] : [request.source]), ...request.references];

  if (pictures.length === 0) {
    const spec = VENICE_MODELS.find((candidate) => candidate.model === request.model);
    const ratio = request.format?.aspectRatio ?? RATIOS[request.size];
    const canvas = request.format?.canvas ?? spec?.ratios !== true;
    const dimensions = canvas ? CANVASES[ratio] : { aspect_ratio: ratio };
    const resolution = request.format?.resolution;

    return {
      route: 'generate',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model,
        prompt: request.prompt,
        ...dimensions,
        ...(resolution === undefined ? {} : { resolution }),
        format: 'png',
        return_binary: true,
      }),
    };
  }

  const several = pictures.length > 1;

  const form = new FormData();

  const field = several ? 'images' : 'image';
  const modelField = several ? 'modelId' : 'model';

  form.set(modelField, request.model);
  form.set('prompt', request.prompt);
  form.set('output_format', 'png');

  if (request.format !== undefined) {
    form.set('aspect_ratio', request.format.aspectRatio);

    if (request.format.resolution !== undefined) {
      form.set('resolution', request.format.resolution);
    }
  }

  for (const [index, picture] of pictures.entries()) {
    form.append(
      field,
      new Blob([picture], { type: 'image/png' }),
      `picture-${String(index + 1)}.png`,
    );
  }

  return { route: several ? 'multi-edit' : 'edit', body: form };
}
