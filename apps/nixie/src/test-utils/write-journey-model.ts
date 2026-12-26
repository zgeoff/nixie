import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createDeploymentProvider, streamModelAnswer } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { CommandIO } from '../run-nixie-command.ts';
import type { NixieModelDeps } from '../start/types.ts';
import { buildSplitRuntime } from './build-split-runtime.ts';
import { createTestStack } from './create-test-stack.ts';
import { readGuestProgram } from './read-guest-program.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';

type JourneyAnswer = Parameters<typeof buildMessagesStream>[0];

// One answer of the scripted model, made from the body of the request it answers, so a later turn
// can use an ID that an earlier tool call returned. A turn that returns a promise holds its answer
// until the promise settles, and one that rejects is a model out of service.
export type JourneyTurn = (body: string) => JourneyAnswer | Promise<JourneyAnswer>;

export interface JourneyModelOptions {
  // Runs the model's code, as nixie start does with a code image set. Left out, nixie has no code
  // image. A restarted nixie finds the sandboxes its last run left on it.
  readonly code?: SandboxRuntime;
}

export interface JourneyModel {
  // The model settings nixie start reads, pointed at the scripted API on this machine.
  readonly env: Readonly<Record<string, string>>;

  // Process sandboxes for the model's requests and the given runtime for its code, in place of
  // impd, and the guest the release build writes.
  readonly ports: Pick<CommandIO, 'openRuntime' | 'readGuestScript'>;

  // The same model for a host that the test opens itself. The guest's code sends each request from
  // this process, so no sandbox, broker or key stands between.
  readonly direct: NixieModelDeps;

  // The body of each request the model got, in order.
  readonly requests: readonly string[];
}

// what the key file holds, which only the host broker reads
const MODEL_KEY = 'journey-model-key';
const MODEL = 'claude-haiku-5-5';
const CONTEXT_WINDOW = 200_000;

// Serves a scripted model on a local port until the test ends, and writes its key into folder. Each
// request runs the release guest as a process of this host, and the next turn answers it. A request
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

  const answerRequest = async (request: Request): Promise<Response> => {
    const body = await request.text();

    const turn = left.shift();

    requests.push(body);

    const run = turn === undefined ? null : await toSettledResult(Promise.resolve(turn(body)));

    if (run?.status === 'rejected') {
      return Response.json({ type: 'error', error: { type: 'api_error' } }, { status: 503 });
    }

    const scriptedAnswer = run === null ? null : run.value;
    const answers = scriptedAnswer === null ? [] : [buildMessagesStream(scriptedAnswer)];
    const scripted = buildScriptedFetch(answers);

    return scripted.send(request.url, { method: request.method, body });
  };

  const answerBrokerRequest = (request: Request): Promise<Response> => {
    invariant(
      request.headers.get('x-api-key') === MODEL_KEY,
      'the broker sent the model a request without the key',
    );

    return answerRequest(request);
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answerBrokerRequest,
  });

  createTestStack().defer(() => server.stop(true));

  const origin = `http://127.0.0.1:${String(server.port)}`;

  return {
    env: {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: MODEL,
      NIXIE_MODEL_BASE_URL: origin,
      NIXIE_LOCAL_ORIGINS: origin,
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: keyPath,
      NIXIE_MODEL_CONTEXT_WINDOW: String(CONTEXT_WINDOW),
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: TEST_IMAGE,
      ...(code === undefined ? {} : { NIXIE_CODE_IMAGE: TEST_IMAGE }),
    },
    ports: {
      openRuntime: (_settings, images) => {
        const runtime =
          code === undefined
            ? processes
            : buildSplitRuntime({
                processes,
                code: { runtime: code, ref: TEST_IMAGE },
                images,
              });

        return Promise.resolve(runtime);
      },
      readGuestScript: readGuestProgram,
    },
    direct: {
      providers: [
        createDeploymentProvider({
          profile: {
            api: 'anthropic-messages',
            model: MODEL,
            baseURL: origin,
            credential: { kind: 'api_key' },
            effort: 'medium',
            cacheLifetime: 'short',
          },
          contextWindow: CONTEXT_WINDOW,
        }),
      ],
      first: { choice: { provider: 'home', model: MODEL, effort: 'medium' } },
      harness: (profile) => ({
        stream: (request, signal) =>
          streamModelAnswer(
            profile,
            request,
            (url, init) => answerRequest(new Request(url, init)),
            signal,
          ),
      }),
    },
    requests,
  };
}
