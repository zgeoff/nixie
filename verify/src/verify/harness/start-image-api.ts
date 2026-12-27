export interface ImageAPI {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

// One pixel each, red then blue, so a check can tell an edit from what it started from.
const DRAWN_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

const EDITED_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

// A stand-in for the image APIs of OpenAI, Google and Venice. It draws a plain picture for each request that
// brings a key, and costs nothing.
export function startImageAPI(): ImageAPI {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/v1/models': () =>
        Response.json({ data: [{ id: 'gpt-image-2.6-flare' }, { id: 'gpt-image-orchard' }] }),
      '/v1beta/models': () => Response.json({ models: [{ name: 'models/gemini-nano-banana-3' }] }),
      '/api/v1/models': () =>
        Response.json({
          data: [
            {
              id: 'z-image-turbo',
              type: 'image',
              model_spec: { constraints: {}, pricing: { generation: { usd: 0.01 } } },
            },
            {
              id: 'firered-image-edit',
              type: 'inpaint',
              model_spec: {
                constraints: { aspectRatios: ['1:1', '16:9'] },
                pricing: { inpaint: { usd: 0.04 } },
              },
            },
            {
              id: 'meadow',
              type: 'image',
              model_spec: {
                constraints: { aspectRatios: ['1:1', '16:9'], resolutions: ['1K', '2K'] },
                pricing: { resolutions: { '1K': { usd: 0.025 }, '2K': { usd: 0.055 } } },
              },
            },
          ],
        }),
      '/v1/images/generations': (request) => answerOpenAI(request, DRAWN_PIXEL),
      '/v1/images/edits': (request) => answerOpenAI(request, EDITED_PIXEL),
      '/api/v1/image/generate': (request) => answerVenice(request, DRAWN_PIXEL),
      '/api/v1/image/edit': (request) => answerVenice(request, EDITED_PIXEL),
      '/api/v1/image/multi-edit': (request) => answerVenice(request, EDITED_PIXEL),
      '/v1beta/interactions': answerGoogle,
    },

    // It runs no model, so any other request ends here and never at the provider.
    fetch: () => new Response(null, { status: 404 }),
  });

  return { url: server.url.href, stop: () => server.stop(true) };
}

async function answerOpenAI(request: Request, pixel: string): Promise<Response> {
  if (request.headers.get('authorization') === null) {
    return new Response(null, { status: 401 });
  }

  const data = await encodePicture(pixel, 'png');

  return Response.json({
    data: [{ b64_json: data }],
    usage: { input_tokens_details: { text_tokens: 100, image_tokens: 0 }, output_tokens: 1000 },
  });
}

async function encodePicture(pixel: string, format: 'png' | 'jpeg'): Promise<string> {
  const picture = new Bun.Image(Uint8Array.fromBase64(pixel)).resize(1024, 1024, { fit: 'fill' });

  const encoded = format === 'png' ? picture.png() : picture.jpeg();

  const bytes = await encoded.bytes();

  return bytes.toBase64();
}

async function answerVenice(request: Request, pixel: string): Promise<Response> {
  if (request.headers.get('authorization') === null) {
    return new Response(null, { status: 401 });
  }

  const data = await encodePicture(pixel, 'png');

  return new Response(Uint8Array.fromBase64(data), { headers: { 'content-type': 'image/png' } });
}

async function answerGoogle(request: Request): Promise<Response> {
  if (request.headers.get('x-goog-api-key') === null) {
    return new Response(null, { status: 401 });
  }

  const asked = await request.text();

  // Only an edit or a reference sends a picture along.
  const pixel = asked.includes('"mime_type":"image/png"') ? EDITED_PIXEL : DRAWN_PIXEL;

  const data = await encodePicture(pixel, 'jpeg');

  return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'image', data }] }] });
}
