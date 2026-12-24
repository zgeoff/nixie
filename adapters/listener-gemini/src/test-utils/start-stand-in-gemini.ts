import { z } from 'zod';
import { KEY_HEADER } from '../constants.ts';

export interface StandInRequest {
  readonly method: string;

  // With its query.
  readonly path: string;
  readonly headers: Headers;
  readonly bytes: Uint8Array;
}

type Reply = (request: StandInRequest) => Promise<Response> | Response;

export interface StandInQuestion {
  readonly model: string;
  readonly prompt: string;
  readonly mediaType: string;
  readonly part: { readonly from: string | null; readonly to: string | null };
  readonly bytes: Uint8Array;
}

export interface StandInGemini {
  // Its address in place of the API's.
  readonly url: string;

  // The question of each request that asked the model one, in order, with the sound that it heard.
  readonly questions: readonly StandInQuestion[];
  readonly requests: readonly StandInRequest[];

  // Answers each question with this text from now on.
  readonly answerWith: (text: string) => void;

  // Answers each request that the text starts, such as "POST /v1beta/interactions", in a way of the
  // test's own.
  readonly replyTo: (start: string, reply: Reply) => void;

  // How many looks an uploaded file is still being read through for.
  readonly holdUploads: (looks: number) => void;

  // The names of the uploaded files that nobody deleted.
  readonly listFiles: () => readonly string[];
  readonly stop: () => Promise<void>;
}

const textPart = z.object({ type: z.literal('text'), text: z.string() });

const soundPart = z.object({
  type: z.literal('audio'),
  mime_type: z.string(),
  data: z.string().optional(),
  uri: z.string().optional(),
  processing: z
    .object({ start_offset: z.string().optional(), end_offset: z.string().optional() })
    .optional(),
});

const interaction = z.object({ model: z.string(), input: z.tuple([textPart, soundPart]) });

// The parts of Gemini's API that nixie uses, on this machine. It takes any key but one that ends in
// "wrong", and answers that one as Gemini does.
export function startStandInGemini(): StandInGemini {
  const questions: StandInQuestion[] = [];
  const requests: StandInRequest[] = [];

  const files = new Map<string, Uint8Array>();
  const replies = new Map<string, Reply>();

  const script = { answer: 'A door creaks twice.', looks: 0 };

  const describeFile = (origin: string, name: string) => ({
    name,
    uri: `${origin}/v1beta/${name}`,
    state: script.looks > 0 ? 'PROCESSING' : 'ACTIVE',
  });

  const answerQuestion = (request: StandInRequest): Response => {
    const asked = interaction.parse(JSON.parse(new TextDecoder().decode(request.bytes)));
    const [text, sound] = asked.input;
    const name = /files\/[\w-]+$/u.exec(sound.uri ?? '')?.[0] ?? '';

    questions.push({
      model: asked.model,
      prompt: text.text,
      mediaType: sound.mime_type,
      part: {
        from: sound.processing?.start_offset ?? null,
        to: sound.processing?.end_offset ?? null,
      },
      bytes:
        sound.data === undefined
          ? (files.get(name) ?? new Uint8Array())
          : Uint8Array.fromBase64(sound.data),
    });

    return Response.json({
      status: 'completed',
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'Hm.' }] },
        { type: 'model_output', content: [{ type: 'text', text: script.answer }] },
      ],
    });
  };

  const answerFile = (request: StandInRequest, origin: string): Response => {
    const name = request.path.replace('/v1beta/', '');

    if (request.method === 'DELETE') {
      files.delete(name);

      return Response.json({});
    }

    script.looks = Math.max(script.looks - 1, 0);

    return Response.json(describeFile(origin, name));
  };

  const answerUpload = (request: StandInRequest, origin: string): Response => {
    if (!request.path.includes('upload_id=')) {
      return new Response(null, {
        headers: { 'x-goog-upload-url': `${origin}/upload/v1beta/files?upload_id=fern` },
      });
    }

    const name = `files/fern-${String(files.size + 1)}`;

    files.set(name, request.bytes);

    return Response.json({ file: describeFile(origin, name) });
  };

  const answerRequest = async (received: Request): Promise<Response> => {
    const url = new URL(received.url);

    const request = {
      method: received.method,
      path: `${url.pathname}${url.search}`,
      headers: received.headers,
      bytes: await received.bytes(),
    };

    requests.push(request);

    const line = `${request.method} ${request.path}`;
    const found = [...replies].find(([start]) => line.startsWith(start));

    if (found !== undefined) {
      return found[1](request);
    }

    if (request.headers.get(KEY_HEADER)?.endsWith('wrong') !== false) {
      return buildKeyRefusal();
    }

    if (line === 'POST /v1beta/interactions') {
      return answerQuestion(request);
    }

    return request.path.startsWith('/upload/')
      ? answerUpload(request, url.origin)
      : answerFile(request, url.origin);
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
  });

  return {
    url: `${server.url.origin}/v1beta`,
    questions,
    requests,
    answerWith: (text) => {
      script.answer = text;
    },
    replyTo: (start, reply) => {
      replies.set(start, reply);
    },
    holdUploads: (looks) => {
      script.looks = looks;
    },
    listFiles: () => [...files.keys()],
    stop: () => server.stop(true),
  };
}

// What Gemini answers a key that it doesn't know, in the array that it wraps an error in.
function buildKeyRefusal(): Response {
  const message = 'API key not valid. Please pass a valid API key.';

  return Response.json(
    [
      {
        error: {
          code: 400,
          message,
          status: 'INVALID_ARGUMENT',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'API_KEY_INVALID',
              domain: 'googleapis.com',
            },
          ],
        },
      },
    ],
    { status: 400 },
  );
}
