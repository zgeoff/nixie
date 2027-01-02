import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { parseOpenAIReply } from './parse-openai-reply.ts';
import type { DrawRequest, ImageProvider } from './types.ts';

const HOST = 'api.openai.com';
const modelEntry = z.object({ id: z.string() });
const catalogue = z.object({ data: z.array(modelEntry) });

const CANVASES: Readonly<Record<string, readonly [string, string]>> = {
  '1:1': ['1024x1024', '2048x2048'],
  '3:2': ['1536x1024', '2304x1536'],
  '2:3': ['1024x1536', '1536x2304'],
  '16:9': ['1536x864', '2048x1152'],
  '9:16': ['864x1536', '1152x2048'],
  '4:3': ['1280x960', '2048x1536'],
  '3:4': ['960x1280', '1536x2048'],
};

const SUPPORTED = ['2.6', '2.5']
  .flatMap((version) => [
    {
      model: `gpt-image-${version}-flare`,
      name: `GPT Image ${version} Flare`,
      description: 'Quick illustrations and edits',
    },
    {
      model: `gpt-image-${version}-sunburst`,
      name: `GPT Image ${version} Sunburst`,
      description: 'Detailed compositions and precise edits',
    },
  ])
  .map((model) => withFormats(model));

// See https://developers.openai.com/api/docs/guides/image-generation.
export function createOpenAIImages() {
  return {
    id: 'openai',
    name: 'OpenAI',
    host: HOST,
    models: SUPPORTED,
    listModels: async (context) => {
      const response = await context.network.fetch(`https://${HOST}/v1/models`, {
        secret: context.secret,
        signal: context.signal,
      });

      if (!response.ok) {
        // An unread body keeps the request in flight. A close that fails must not hide the status.
        await toSettledResult(Promise.resolve(response.body?.cancel()));

        return { status: response.status };
      }

      const body: unknown = await response.json();

      const listed = catalogue.parse(body);
      const names = listed.data.map((entry) => entry.id);

      return names
        .filter((name) => /^gpt-image-[a-z0-9.-]{1,64}$/u.test(name))
        .map((name) => describeModel(name));
    },
    takes: { source: true, references: true },
    keySites: {
      origins: [`https://${HOST}`],
      paths: ['/v1/images', '/v1/models'],
      methods: ['POST', 'GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    draw: async (request, context) => {
      const pictures = [
        ...(request.source === null ? [] : [request.source]),
        ...request.references,
      ];

      const endpoint = pictures.length > 0 ? 'edits' : 'generations';
      const sent = pictures.length > 0 ? buildEdit(request, pictures) : buildGeneration(request);

      const response = await context.network.fetch(`https://${HOST}/v1/images/${endpoint}`, {
        method: 'POST',
        ...sent,
        secret: context.secret,
        signal: context.signal,
      });

      const text = await response.text();

      const reply = parseOpenAIReply(response, text, request.model);

      if (response.status === 401 && reply.kind === 'failed') {
        await context.noteKeyRefused?.();

        return { ...reply, kind: 'refused' };
      }

      return reply;
    },
  } satisfies ImageProvider;
}

interface ModelName {
  readonly model: string;
  readonly name: string;
  readonly description: string;
}

function withFormats(model: ModelName) {
  return {
    ...model,
    generate: true,
    edit: true,
    maxReferences: 4,
    aspectRatios: Object.keys(CANVASES),
    resolutions: { '1K': 0.06, '2K': 0.12 },
    dollars: { '1024x1024': 0.06, '1536x1024': 0.05, '1024x1536': 0.05 },
  };
}

function describeModel(name: string) {
  const family = name.replace(/-\d{4}-\d{2}-\d{2}$/u, '');
  const bundled = SUPPORTED.find((entry) => entry.model === family);

  if (bundled !== undefined) {
    return family === name ? bundled : { ...bundled, model: name, name };
  }

  return {
    model: name,
    name,
    description: '',
    generate: true,
    edit: true,
    maxReferences: 4,
    dollars: { '1024x1024': null, '1536x1024': null, '1024x1536': null },
  };
}

// The source comes first, so the provider edits it, and each reference follows.
function buildEdit(request: DrawRequest, pictures: readonly Uint8Array<ArrayBuffer>[]) {
  const form = new FormData();

  form.set('model', request.model);
  form.set('prompt', request.prompt);
  form.set('size', pickCanvas(request));

  for (const [index, bytes] of pictures.entries()) {
    const picture = new Blob([bytes], { type: 'image/png' });

    form.append('image[]', picture, `picture-${String(index + 1)}.png`);
  }

  return { body: form };
}

function pickCanvas(request: DrawRequest): string {
  const format = request.format;

  if (format === undefined) {
    return request.size;
  }

  return CANVASES[format.aspectRatio]?.[format.resolution === '2K' ? 1 : 0] ?? request.size;
}

function buildGeneration(request: DrawRequest) {
  return {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: request.model,
      prompt: request.prompt,
      size: pickCanvas(request),
    }),
  };
}
