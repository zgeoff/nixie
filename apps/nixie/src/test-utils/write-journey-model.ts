import { onTestFinished } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { Sandbox, SandboxSpec } from '@heynixie/sandbox';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox-docker/test-utils';
import { isRecord } from '@zgeoff/std';
import type { ModelHostPorts } from '../model-guest/start-model-from-settings.ts';
import { writeReleaseBundle } from '../release/write-release-bundle.ts';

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

  // Docker sandboxes in place of impd, and the guest the release build writes.
  readonly ports: ModelHostPorts;

  // The body of each conversation request the model got, in order.
  readonly requests: readonly string[];

  // The body of each request of each task, by the task's name, in order.
  readonly taskRequests: Readonly<Record<string, readonly string[]>>;

  // The ID of each code sandbox this model's nixie created, in order, across restarts.
  readonly codeSandboxIDs: readonly string[];
}

const MODEL_ORIGIN = 'https://models.journey.test';

// the name nixie start pins the code image under
const CODE_IMAGE_NAME = 'nixie-code';

// The requests and the turns left of the conversation, whose name is null, or of one task.
interface JourneyRoute {
  readonly name: string | null;
  readonly requests: string[];
  readonly left: JourneyTurn[];
}

// Writes a scripted model's key into folder and returns the model, behind the real model route: each request runs the release guest in a Docker
// sandbox, through the host broker, and is answered by the next turn. A request past the last turn
// gets an error, so a re-delivery shows as an extra request.
export async function writeJourneyModel(
  folder: string,
  turns: readonly JourneyTurn[],
  options: JourneyModelOptions = {},
): Promise<JourneyModel> {
  const keyPath = join(folder, 'model.key');

  await writeFile(keyPath, 'journey-model-key\n');

  const conversation: JourneyRoute = { name: null, requests: [], left: [...turns] };
  const codeSandboxIDs: string[] = [];

  const tasks = Object.entries(options.tasks ?? {}).map(([name, taskTurns]): JourneyRoute => ({
    name,
    requests: [],
    left: [...taskTurns],
  }));

  const answer = async (url: string, init: RequestInit) => {
    const body = await new Request(url, init).text();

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
      openSandboxes: async (toolTarget) => {
        const sandboxes = await setupTestSandboxes(toolTarget);

        // code runs as root with a writable work folder, as the code image's VM gives it
        const codeSandboxes = await setupTestSandboxes(toolTarget, {
          writablePaths: ['/work', '/opt/nixie'],
        });

        const createCode = async (spec: SandboxSpec) => {
          const sandbox = await codeSandboxes.adapter.create(spec);

          codeSandboxIDs.push(sandbox.id);

          onTestFinished(() => destroyLeftSandbox(sandbox));

          return sandbox;
        };

        const images = new Map<string, string>();

        return {
          ...sandboxes.adapter,
          addImage: (image) => {
            images.set(image.name, image.ref);

            return Promise.resolve();
          },
          create: (spec: SandboxSpec) => {
            const pinned = { ...spec, image: images.get(spec.image) ?? spec.image };

            return spec.image === CODE_IMAGE_NAME ? createCode(pinned) : sandboxes.create(pinned);
          },
        };
      },
      readGuestScript: () => readReleaseGuest(folder),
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

// A restart removes the code sandbox a stop left while the end of the test destroys it too, and
// Docker refuses the second removal while the first is still in progress.
async function destroyLeftSandbox(sandbox: Sandbox): Promise<void> {
  try {
    await sandbox.destroy();
  } catch (error) {
    if (!String(error).includes('is already in progress')) {
      throw error;
    }
  }
}

async function readReleaseGuest(folder: string): Promise<Uint8Array<ArrayBuffer>> {
  const bundleDir = await mkdtemp(join(folder, 'bundle-'));

  await writeReleaseBundle(bundleDir);

  const bytes = await Bun.file(join(bundleDir, 'model-guest.js')).arrayBuffer();

  return new Uint8Array(bytes);
}
