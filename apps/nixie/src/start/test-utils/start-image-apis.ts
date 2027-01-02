import { onTestFinished } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';

interface ImageRequest {
  readonly path: string;
  readonly key: string | null;

  // What the request sends, as text. Bytes that are no text read as the replacement character.
  readonly body: string;
}

// OpenAI's, Venice's and Google's image APIs on loopback, which draw a picture for each request. The test's end
// stops them.
export function startImageAPIs() {
  const requests: ImageRequest[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    if (request.method === 'GET') {
      if (path === '/v1/models') {
        return Response.json({
          data: [{ id: 'gpt-image-2.6-flare' }, { id: 'gpt-image-orchard' }, { id: 'other' }],
        });
      }

      if (path === '/v1beta/models') {
        return Response.json({
          models: [
            { name: 'models/gemini-nano-banana-3' },
            { name: 'models/gemini-nano-banana-orchard' },
          ],
        });
      }

      return Response.json({ data: [], models: [] });
    }

    const body = await request.text();

    const key = request.headers.get('x-goog-api-key') ?? request.headers.get('authorization');

    requests.push({ path, key, body });

    if (key?.endsWith('-rejected') === true) {
      return Response.json({ error: { message: 'The key is invalid.' } }, { status: 401 });
    }

    const isGemini = path === '/v1beta/interactions';
    const format = isGemini ? 'jpeg' : 'png';

    const picture = await encodeTestPicture({ width: 48, height: 32 }, format);

    if (path.startsWith('/api/v1/image/')) {
      return new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } });
    }

    const data = picture.toBase64();

    return isGemini
      ? Response.json({ steps: [{ type: 'model_output', content: [{ type: 'image', data }] }] })
      : Response.json({ data: [{ b64_json: data }] });
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(() => site.stop(true));

  const url = `http://127.0.0.1:${String(site.port)}`;

  return {
    requests,

    // The stand-in for each provider's origin.
    standIns: {
      'https://api.openai.com': url,
      'https://api.venice.ai': url,
      'https://generativelanguage.googleapis.com': url,
    },
  };
}
