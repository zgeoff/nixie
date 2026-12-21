import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { TEST_IMAGE, setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import type { TestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { ModelHostPorts } from '../model-guest/start-model-from-settings.ts';
import { readModelGuest } from './read-model-guest.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';

type JourneyAnswer = Parameters<typeof buildMessagesStream>[0];

// One answer of the scripted model, made from the body of the request it answers, so a later turn
// can use an ID that an earlier tool call returned. A turn that returns a promise holds its answer
// until the promise settles.
export type JourneyTurn = (body: string) => JourneyAnswer | Promise<JourneyAnswer>;

export interface JourneyModelOptions {
  // The turns of each task by its name. A request whose system prompt names the task gets the
  // task's next turn; every other request gets the conversation's.
  readonly tasks?: Readonly<Record<string, readonly JourneyTurn[]>>;

  // Runs the model's code in Docker sandboxes of the test image, as nixie start does with a code
  // image set. Without it nixie has no code image.
  readonly hasCode?: boolean;
}

export interface JourneyModel {
  // The model settings nixie start reads, pointed at the scripted API.
  readonly env: Readonly<Record<string, string>>;

  // The platform fetch nixie start sends through: the scripted API for the model's origin, and the
  // real fetch for everything else.
  readonly fetch: typeof fetch;

  // Process sandboxes for the guests and the Docker runtime for the model's code, in place of impd, and
  // the guest the release build writes.
  readonly ports: ModelHostPorts;

  // The body of each conversation request the model got, in order.
  readonly requests: readonly string[];

  // The body of each request of each task, by the task's name, in order.
  readonly taskRequests: Readonly<Record<string, readonly string[]>>;

  // The ID of each code sandbox this model's nixie created, in order, across restarts.
  readonly codeSandboxIDs: readonly string[];
}

const MODEL_ORIGIN = 'https://models.journey.test';

// what the key file holds, which only the host broker reads
const MODEL_KEY = 'journey-model-key';

// the name nixie start pins the code image under
const CODE_IMAGE_NAME = 'nixie-code';

// The Docker runtime the model's code runs on, opened by the first code run.
interface CodeRuntimeHolder {
  runtime: Promise<TestRuntime> | null;
}

// The requests and the turns left of the conversation, whose name is null, or of one task.
interface JourneyRoute {
  readonly name: string | null;
  readonly requests: string[];
  readonly left: JourneyTurn[];
}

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

  const conversation: JourneyRoute = { name: null, requests: [], left: [...turns] };
  const codeSandboxIDs: string[] = [];

  // Opened by the first code run and kept across restarts, so a test that runs no code needs no
  // Docker, and a restarted nixie finds the sandboxes its last run left.
  const code: CodeRuntimeHolder = { runtime: null };

  const tasks = Object.entries(options.tasks ?? {}).map(([name, taskTurns]): JourneyRoute => ({
    name,
    requests: [],
    left: [...taskTurns],
  }));

  const answer = async (url: string, init: RequestInit) => {
    const request = new Request(url, init);

    const body = await request.text();

    invariant(
      request.headers.get('x-api-key') === MODEL_KEY,
      'the broker sent the model a request without the key',
    );

    const system = readSystemText(body);
    const route = tasks.find((task) => system.includes(task.name ?? '')) ?? conversation;
    const turn = route.left.shift();

    route.requests.push(body);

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
      ...(options.hasCode === true ? { NIXIE_CODE_IMAGE: TEST_IMAGE } : {}),
    },
    fetch: send,
    ports: {
      openSandboxes: (toolTarget) => {
        const guests = setupProcessSandboxes(toolTarget);

        const images = new Map<string, string>();

        return Promise.resolve({
          checkRuntime: guests.checkRuntime,
          addImage: (image) => {
            images.set(image.name, image.ref);

            return Promise.resolve();
          },
          create: (spec) => guests.create({ ...spec, image: images.get(spec.image) ?? spec.image }),
          removeOwned: guests.removeOwned,
        });
      },
      openRuntime: () =>
        Promise.resolve({
          networks: ['none'],
          create: async (id, spec, guestAnswer) => {
            const opened = await openCodeRuntime(code);

            codeSandboxIDs.push(id);

            // nixie start names the code image as impd holds it, and Docker holds the test image
            const pinned = {
              ...spec,
              image: spec.image === CODE_IMAGE_NAME ? TEST_IMAGE : spec.image,
            };

            return opened.runtime.create(id, pinned, guestAnswer);
          },
          open: async (id, spec, guestAnswer) => {
            const opened = await openCodeRuntime(code);

            return opened.runtime.open(id, spec, guestAnswer);
          },
          sleep: async (id) => {
            const opened = await openCodeRuntime(code);

            await opened.runtime.sleep(id);
          },
          destroy: async (id) => {
            const opened = await openCodeRuntime(code);

            await opened.runtime.destroy(id);
          },
        }),
      readGuestScript: readModelGuest,
    },
    requests: conversation.requests,
    taskRequests: Object.fromEntries(
      tasks.map((task) => [String(task.name), task.requests] as const),
    ),
    codeSandboxIDs,
  };
}

function readSystemText(body: string): string {
  const parsed: unknown = JSON.parse(body);

  return isRecord(parsed) ? JSON.stringify(parsed['system'] ?? '') : '';
}

// Code runs as root with a writable work folder, as the code image's VM gives it. The end of the
// test removes every container the runtime made.
function openCodeRuntime(code: CodeRuntimeHolder): Promise<TestRuntime> {
  code.runtime ??= setupTestRuntime({ writablePaths: ['/work', '/opt/nixie'] });

  return code.runtime;
}
