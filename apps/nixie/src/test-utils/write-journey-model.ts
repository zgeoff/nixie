import { join } from 'node:path';
import type { buildMessagesStream } from '@heynixie/model-provider/test-utils';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import invariant from 'tiny-invariant';
import type { CommandIO } from '../run-nixie-command.ts';
import { buildSplitRuntime } from './build-split-runtime.ts';
import { buildTestModel } from './build-test-model.ts';
import { connectStoredModels } from './connect-stored-models.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { readGuestProgram } from './read-guest-program.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';
import type { InstalledStore } from './write-installed-store.ts';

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
  readonly origin: string;

  readonly env: Readonly<Record<string, string>>;

  // The model choice, process sandboxes for its requests, and the guest the release build writes.
  readonly ports: Pick<CommandIO, 'openRuntime' | 'readGuestScript'> &
    Required<Pick<CommandIO, 'model'>>;

  // Connects an account at this model's address in a store that no nixie runs on, and does nothing for
  // a store that it connected before.
  readonly connect: (store: InstalledStore, nowMs: number) => Promise<void>;

  // The body of each request the model got, in order.
  readonly requests: readonly string[];
}

// Serves a scripted model on a local port until the test ends. Each request runs the release guest
// as a process of this host, and the next turn answers it. A request
// past the last turn gets an error, so a re-delivery shows as an extra request.
export function writeJourneyModel(
  folder: string,
  turns: readonly JourneyTurn[],
  stack: AsyncDisposableStack,
  options: JourneyModelOptions = {},
): Promise<JourneyModel> {
  return Promise.try(() => startJourneyModel(folder, turns, stack, options));
}

function startJourneyModel(
  folder: string,
  turns: readonly JourneyTurn[],
  stack: AsyncDisposableStack,
  options: JourneyModelOptions,
): JourneyModel {
  const responder = createJourneyResponder(turns);
  const code = options.code;
  const processes = setupProcessSandboxes(stack);

  const answerBrokerRequest = (request: Request): Promise<Response> => {
    invariant(
      request.headers.get('x-api-key') === 'home-test-key' && !request.headers.has('authorization'),
      'the broker sent the scripted model something other than its own key',
    );

    return responder.answerRequest(request);
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answerBrokerRequest,
  });

  stack.defer(() => server.stop(true));

  const origin = `http://127.0.0.1:${String(server.port)}`;

  const model = buildTestModel({
    baseURL: origin,
    model: responder.model,
    effort: 'medium',
    contextWindow: responder.contextWindow,
  });

  const connected = new Set<string>();

  return {
    origin,
    env: {
      NIXIE_LOCAL_ORIGINS: origin,
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: TEST_IMAGE,
      ...(code === undefined ? {} : { NIXIE_CODE_IMAGE: TEST_IMAGE }),
    },
    ports: {
      model,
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
    connect: async (store, nowMs) => {
      if (!connected.has(store.dataPath)) {
        await connectStoredModels(store, model, nowMs);

        connected.add(store.dataPath);
      }
    },
    requests: responder.requests,
  };
}
