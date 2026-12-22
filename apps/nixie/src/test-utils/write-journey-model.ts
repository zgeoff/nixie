import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import invariant from 'tiny-invariant';
import type { CommandIO } from '../run-nixie-command.ts';
import { buildSplitRuntime } from './build-split-runtime.ts';
import { readModelGuest } from './read-model-guest.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';

type JourneyAnswer = Parameters<typeof buildMessagesStream>[0];

// One answer of the scripted model, made from the body of the request it answers, so a later turn
// can use an ID that an earlier tool call returned. A turn that returns a promise holds its answer
// until the promise settles.
export type JourneyTurn = (body: string) => JourneyAnswer | Promise<JourneyAnswer>;

export interface JourneyModelOptions {
  // Runs the model's code, as nixie start does with a code image set. Left out, nixie has no code
  // image. A restarted nixie finds the sandboxes its last run left on it.
  readonly code?: SandboxRuntime;
}

export interface JourneyModel {
  // The model settings nixie start reads, pointed at the scripted API.
  readonly env: Readonly<Record<string, string>>;

  // The platform fetch nixie start sends through: the scripted API for the model's origin, and the
  // real fetch for everything else.
  readonly fetch: typeof fetch;

  // Process sandboxes for the model's requests and the given runtime for its code, in place of
  // impd, and the guest the release build writes.
  readonly ports: Pick<CommandIO, 'openRuntime' | 'readGuestScript'>;

  // The body of each request the model got, in order.
  readonly requests: readonly string[];
}

const MODEL_ORIGIN = 'https://models.journey.test';

// what the key file holds, which only the host broker reads
const MODEL_KEY = 'journey-model-key';

// Writes a scripted model's key into folder and returns the model. Each request runs the release
// guest as a process of this host, through the host broker, and the next turn answers it. A request
// past the last turn gets an error, so a re-delivery shows as an extra request.
export async function writeJourneyModel(
  folder: string,
  turns: readonly JourneyTurn[],
  options: JourneyModelOptions = {},
): Promise<JourneyModel> {
  const keyPath = join(folder, 'model.key');

  await writeFile(keyPath, `${MODEL_KEY}\n`);

  const requests: string[] = [];
  const left = [...turns];
  const code = options.code;
  const processes = setupProcessSandboxes();

  const answer = async (url: string, init: RequestInit) => {
    const request = new Request(url, init);

    const body = await request.text();

    invariant(
      request.headers.get('x-api-key') === MODEL_KEY,
      'the broker sent the model a request without the key',
    );

    const turn = left.shift();

    requests.push(body);

    const scriptedAnswer = turn === undefined ? null : await turn(body);
    const answers = scriptedAnswer === null ? [] : [buildMessagesStream(scriptedAnswer)];
    const scripted = buildScriptedFetch(answers);

    return scripted.send(url, { ...init, body });
  };

  const send: typeof fetch = Object.assign(
    (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);

      return url.startsWith(MODEL_ORIGIN) ? answer(url, init ?? {}) : fetch(input, init);
    },
    { preconnect: fetch.preconnect },
  );

  return {
    env: {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: MODEL_ORIGIN,
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: keyPath,
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: TEST_IMAGE,
      ...(code === undefined ? {} : { NIXIE_CODE_IMAGE: TEST_IMAGE }),
    },
    fetch: send,
    ports: {
      openRuntime: (_settings, images) => {
        const runtime =
          code === undefined ? processes : buildSplitRuntime({ processes, code, images });

        return Promise.resolve(runtime);
      },
      readGuestScript: readModelGuest,
    },
    requests,
  };
}
