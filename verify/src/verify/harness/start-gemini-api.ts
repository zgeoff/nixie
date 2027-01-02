import { GEMINI_ORIGIN } from './constants.ts';

export interface GeminiAPI {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

export interface GeminiStandIns {
  readonly pictures: string;
  readonly recordings: string;
}

// One address for the two stand-ins that Gemini's own address leads to: a request to draw goes to the
// one for pictures, and a question about a sound, or a file for one, to the one for recordings.
export function startGeminiAPI(standIns: GeminiStandIns): GeminiAPI {
  const answerRequest = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    const body = await request.bytes();

    const isDrawing =
      url.pathname === '/v1beta/models' ||
      (url.pathname === '/v1beta/interactions' &&
        !new TextDecoder().decode(body).includes('"type":"audio"'));

    const headers = new Headers(request.headers);

    headers.delete('host');

    const standIn = isDrawing ? standIns.pictures : standIns.recordings;

    const answer = await fetch(new URL(`${url.pathname}${url.search}`, standIn), {
      method: request.method,
      headers,
      body: body.length === 0 ? null : body,
    });

    const uploadURL = URL.parse(answer.headers.get('x-goog-upload-url') ?? '');

    if (uploadURL === null) {
      return answer;
    }

    // nixie sends a file only to Gemini's own address, never to the stand-in's.
    return new Response(null, {
      headers: { 'x-goog-upload-url': `${GEMINI_ORIGIN}${uploadURL.pathname}${uploadURL.search}` },
    });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  return { url: server.url.origin, stop: () => server.stop(true) };
}
