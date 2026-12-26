import { parseGeminiReply } from './parse-gemini-reply.ts';
import type { DrawRequest, ImageProvider, ImageSize } from './types.ts';

const HOST = 'generativelanguage.googleapis.com';
const PATH = '/v1beta/interactions';

// The revision of the API that the request and the reply here follow.
const API_REVISION = '2026-05-20';

// See https://ai.google.dev/gemini-api/docs/image-generation.
export function createGeminiImages(): ImageProvider {
  return {
    id: 'gemini',
    name: 'Google Gemini',
    host: HOST,
    takes: { source: true, references: true },
    keySites: {
      origins: [`https://${HOST}`],
      paths: [PATH],
      methods: ['POST'],
      placement: { kind: 'header', header: 'x-goog-api-key' },
    },
    draw: async (request, context) => {
      const response = await context.network.fetch(`https://${HOST}${PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-revision': API_REVISION },
        body: JSON.stringify(buildInteraction(request)),
        secret: context.secret,
        signal: context.signal,
      });

      const text = await response.text();

      return parseGeminiReply(response, text);
    },
  };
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
      aspect_ratio: ASPECT_RATIOS[request.size],

      // the price of a picture is fixed by its size
      image_size: '1K',
    },
  };
}
