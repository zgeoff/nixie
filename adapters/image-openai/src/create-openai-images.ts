import { parseOpenAIReply } from './parse-openai-reply.ts';
import type { DrawRequest, ImageProvider } from './types.ts';

const HOST = 'api.openai.com';

// See https://developers.openai.com/api/docs/guides/image-generation.
export function createOpenAIImages(): ImageProvider {
  return {
    id: 'openai',
    name: 'OpenAI',
    host: HOST,
    takes: { source: true, references: true },
    keySites: {
      origins: [`https://${HOST}`],
      paths: ['/v1/images'],
      methods: ['POST'],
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

      return parseOpenAIReply(response, text);
    },
  };
}

// The price of a picture is fixed only at a named quality.
const QUALITY = 'high';

// The source comes first, so the provider edits it, and each reference follows.
function buildEdit(request: DrawRequest, pictures: readonly Uint8Array<ArrayBuffer>[]) {
  const form = new FormData();

  form.set('model', request.model);
  form.set('prompt', request.prompt);
  form.set('size', request.size);
  form.set('quality', QUALITY);

  for (const [index, bytes] of pictures.entries()) {
    const picture = new Blob([bytes], { type: 'image/png' });

    form.append('image[]', picture, `picture-${String(index + 1)}.png`);
  }

  return { body: form };
}

function buildGeneration(request: DrawRequest) {
  return {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: request.model,
      prompt: request.prompt,
      size: request.size,
      quality: QUALITY,
    }),
  };
}
