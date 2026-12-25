import type { Clock } from '@heynixie/kernel';
import {
  ANSWER_LIMIT_MS,
  API_REVISION,
  GEMINI_DEFAULTS,
  GEMINI_URL,
  KEY_HEADER,
  MOST_PROMPT_BYTES,
} from './constants.ts';
import { failures } from './failures.ts';
import { buildInteraction } from './question/build-interaction.ts';
import { buildPrompt } from './question/build-prompt.ts';
import { isInline } from './question/is-inline.ts';
import { parseAnswer } from './reply/parse-answer.ts';
import { sendRequest } from './reply/send-request.ts';
import type { Asked, GeminiLine, ListenerContext, SoundSource } from './types.ts';
import { removeRecording } from './upload/remove-recording.ts';
import { uploadRecording } from './upload/upload-recording.ts';
import { waitUntilReady } from './upload/wait-until-ready.ts';

export interface GeminiListenerOptions {
  // Times the whole question, because a send's own limit starts again with each request.
  readonly clock: Clock;

  // Where the API is, which is Google's own address when left out. The user's key goes nowhere else.
  readonly url?: string;
}

// Gemini as the model that listens to a recording.
export function createGeminiListener(options: GeminiListenerOptions) {
  const url = options.url ?? GEMINI_URL;

  const origin = new URL(url).origin;

  return {
    name: 'Gemini',
    origin,
    keySites: {
      origins: [origin],
      methods: ['GET', 'POST', 'DELETE'],
      placement: { kind: 'header', header: KEY_HEADER },
    } as const,
    defaults: GEMINI_DEFAULTS,
    ask: async (asked: Asked, context: ListenerContext): Promise<string> => {
      // The price of a question covers no longer prompt.
      if (Buffer.byteLength(buildPrompt(asked)) > MOST_PROMPT_BYTES) {
        throw failures.questionTooLong();
      }

      const settled = new AbortController();
      const limit = new AbortController();

      const waitForLimit = async () => {
        await options.clock.sleep(ANSWER_LIMIT_MS, settled.signal);

        if (!settled.signal.aborted) {
          limit.abort();
        }
      };

      void waitForLimit();
      const line = { ...context, url, clock: options.clock };

      try {
        return await askWithin(
          { ...line, signal: AbortSignal.any([context.signal, limit.signal]) },
          asked,
          (name) => {
            // The question is over, so a slow delete makes it no later.
            settled.abort();

            return removeRecording(line, name);
          },
        );
      } catch (error) {
        throw limit.signal.aborted ? failures.tookTooLong() : error;
      } finally {
        settled.abort();
      }
    },
  };
}

async function askWithin(
  line: GeminiLine,
  asked: Asked,
  remove: (name: string) => Promise<void>,
): Promise<string> {
  const { bytes, ...question } = asked;
  const otherBytes = Buffer.byteLength(JSON.stringify(buildInteraction(question, { data: '' })));

  const ask = async (source: SoundSource) => {
    const reply = await sendRequest(line, {
      method: 'POST',
      url: `${line.url}/interactions`,
      headers: { 'content-type': 'application/json', 'api-revision': API_REVISION },
      body: JSON.stringify(buildInteraction(question, source)),
      isBilled: true,
    });

    const answer = parseAnswer(reply.text);

    if (answer === null) {
      throw failures.unreadable();
    }

    if (answer === '') {
      throw failures.noAnswer();
    }

    return answer;
  };

  if (isInline({ fileBytes: bytes.byteLength, otherBytes })) {
    return ask({ data: bytes.toBase64() });
  }

  const uploaded = await uploadRecording(line, asked);

  try {
    const uri = await waitUntilReady(line, uploaded);

    return await ask({ uri });
  } finally {
    await remove(uploaded.name);
  }
}
