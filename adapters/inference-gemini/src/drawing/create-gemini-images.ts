import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { buildInteractionRequest } from '../build-interaction-request.ts';
import { GEMINI_URL, KEY_HEADER } from '../constants.ts';
import { isKeyRefused } from '../reply/is-key-refused.ts';
import { parseGeminiReply } from './parse-gemini-reply.ts';
import type { DrawRequest, ImageProvider, ImageSize } from './types.ts';

const api = new URL(GEMINI_URL);

const modelEntry = z.object({ name: z.string() });

const catalogue = z.object({
  models: z.array(modelEntry),
  nextPageToken: z.string().optional(),
});

// https://ai.google.dev/gemini-api/docs/pricing, rounded up for the prompt.
const MODELS = [
  {
    model: 'gemini-3.1-flash-image',
    name: 'Nano Banana 2',
    description: 'Illustration and editing',
    generate: true,
    edit: true,
    maxReferences: 4,
    aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'],
    resolutions: { '1K': 0.07, '2K': 0.11, '4K': 0.16 },
    dollars: { '1024x1024': 0.07, '1536x1024': 0.07, '1024x1536': 0.07 },
  },
  {
    model: 'gemini-3.1-flash-lite-image',
    name: 'Nano Banana 2 Lite',
    description: 'Simple illustrations',
    generate: true,
    edit: true,
    maxReferences: 4,
    aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'],
    resolutions: { '1K': 0.04 },
    dollars: { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 },
  },
  {
    model: 'gemini-nano-banana-3',
    name: 'Nano Banana 3',
    description: 'Keep a subject consistent across scenes',
    generate: true,
    edit: true,
    maxReferences: 4,
    aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '4:5', '5:4', '16:9', '9:16', '21:9'],
    resolutions: { '1K': 0.04, '2K': 0.06, '4K': 0.12 },
    dollars: { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 },
  },
  {
    model: 'gemini-nano-banana-2.1',
    name: 'Nano Banana 2.1',
    description: 'Illustration and photo editing',
    generate: true,
    edit: true,
    maxReferences: 4,
    aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '4:5', '5:4', '16:9', '9:16', '21:9'],
    resolutions: { '1K': 0.04, '2K': 0.06, '4K': 0.12 },
    dollars: { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 },
  },
];

// See https://ai.google.dev/gemini-api/docs/image-generation.
export function createGeminiImages() {
  return {
    id: 'gemini',
    name: 'Google Gemini',
    host: api.host,
    models: MODELS,
    listModels: async (context) => {
      const names = new Set<string>();
      const seen = new Set<string>();

      let page = '';

      while (!seen.has(page)) {
        seen.add(page);

        const url = new URL(`${GEMINI_URL}/models?pageSize=1000`);

        if (page !== '') {
          url.searchParams.set('pageToken', page);
        }

        const response = await context.network.fetch(url.href, {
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

        for (const entry of listed.models) {
          names.add(entry.name.replace(/^models\//u, ''));
        }

        page = listed.nextPageToken ?? '';

        if (page === '') {
          break;
        }

        if (seen.size >= 20 || seen.has(page)) {
          return [];
        }
      }

      return [...names]
        .filter(
          (name) =>
            MODELS.some((item) => item.model === name) ||
            /^gemini-nano-banana-[a-z0-9.-]{1,64}$/u.test(name),
        )
        .map(
          (name) =>
            MODELS.find((entry) => entry.model === name) ?? {
              model: name,
              name,
              description: '',
              generate: true,
              edit: true,
              maxReferences: 4,
              dollars: { '1024x1024': null, '1536x1024': null, '1024x1536': null },
            },
        );
    },
    takes: { source: true, references: true },
    keySites: {
      origins: [api.origin],
      paths: [`${api.pathname}/interactions`, `${api.pathname}/models`],
      methods: ['POST', 'GET'],
      placement: { kind: 'header', header: KEY_HEADER },
    },
    draw: async (request, context) => {
      const { url, ...init } = buildInteractionRequest(GEMINI_URL, buildInteraction(request));

      const response = await context.network.fetch(url, {
        ...init,
        secret: context.secret,
        signal: context.signal,
      });

      const text = await response.text();

      const reply = parseGeminiReply(response, text, request.model);

      if (reply.kind === 'failed' && isKeyRefused(response.status, text)) {
        if (response.status !== 403) {
          await context.noteKeyRefused?.();
        }

        return { ...reply, kind: 'refused' };
      }

      return reply;
    },
  } satisfies ImageProvider;
}

const ASPECT_RATIOS: Readonly<Record<ImageSize, string>> = {
  '1024x1024': '1:1',
  '1536x1024': '3:2',
  '1024x1536': '2:3',
};

// The prompt comes first, then the picture to edit, then each reference.
function buildInteraction(request: DrawRequest) {
  const pictures = [...(request.source === null ? [] : [request.source]), ...request.references];

  return {
    model: request.model,
    input: [
      { type: 'text', text: request.prompt },
      ...pictures.map((bytes) => ({
        type: 'image',
        mime_type: 'image/png',
        data: bytes.toBase64(),
      })),
    ],
    response_format: {
      type: 'image',
      mime_type: 'image/jpeg',
      aspect_ratio: request.format?.aspectRatio ?? ASPECT_RATIOS[request.size],

      image_size: request.format?.resolution ?? '1K',
    },
  };
}
