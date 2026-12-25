export interface ImageAPI {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

// One pixel each, red then blue, so a check can tell an edit from what it started from.
const DRAWN_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

const EDITED_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

// A stand-in for the image APIs of OpenAI and Google. It draws a plain picture for each request that
// brings a key, and costs nothing. The other stand-in for Google, which listens to recordings, gets
// each request that asks for no picture.
export function startImageAPI(listenerOrigin: string | null = null): ImageAPI {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/v1/images/generations': (request) => answerOpenAI(request, DRAWN_PIXEL),
      '/v1/images/edits': (request) => answerOpenAI(request, EDITED_PIXEL),
      '/v1beta/interactions': async (request) => {
        const asked = await request.clone().text();

        return listenerOrigin === null || asked.includes('"response_format"')
          ? answerGoogle(request)
          : passOn(request, listenerOrigin);
      },
    },

    // It runs no model, so any other request ends here and never at the provider.
    fetch: (request) =>
      listenerOrigin === null
        ? new Response(null, { status: 404 })
        : passOn(request, listenerOrigin),
  });

  return { url: server.url.href, stop: () => server.stop(true) };
}

async function answerOpenAI(request: Request, pixel: string): Promise<Response> {
  if (request.headers.get('authorization') === null) {
    return new Response(null, { status: 401 });
  }

  const data = await encodePicture(pixel, 'png');

  return Response.json({ data: [{ b64_json: data }] });
}

async function encodePicture(pixel: string, format: 'png' | 'jpeg'): Promise<string> {
  const picture = new Bun.Image(Uint8Array.fromBase64(pixel)).resize(1024, 1024, { fit: 'fill' });

  const encoded = format === 'png' ? picture.png() : picture.jpeg();

  const bytes = await encoded.bytes();

  return bytes.toBase64();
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

async function passOn(request: Request, origin: string): Promise<Response> {
  const asked = new URL(request.url);
  const headers = new Headers(request.headers);

  headers.delete('host');

  return fetch(new URL(`${asked.pathname}${asked.search}`, origin), {
    method: request.method,
    headers,
    body: await request.bytes(),
  });
}
