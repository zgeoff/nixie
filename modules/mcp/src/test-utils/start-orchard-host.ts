import { files } from '@heynixie/files';
import { createKernelPorts, defineFeature } from '@heynixie/kernel';
import type { Policy, Scope } from '@heynixie/kernel';
import {
  buildSubjectsService,
  manualClock,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { THREAD_SUBJECT_TYPE, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createMCP } from '../create-mcp.ts';
import type { MCPOptions } from '../create-mcp.ts';

interface OrchardOptions {
  // What a host of the internet answers, by its name. A host with no answer can't be reached.
  readonly findSite: (hostname: string) => ((request: Request) => Promise<Response>) | undefined;
  readonly policy?: Policy;
  readonly mcp?: Partial<MCPOptions>;
}

const deliveredSchema = z.object({ threadID: z.string(), type: z.string() });
const payloadSchema = z.object({ value: z.unknown() });
const RETURN_URL = 'https://nixie.test/sign-in/return';

// A host with the servers feature, the threads home and task that may use the servers' tools, and a
// browser that is signed in as the session laptop. Its workers run on a clock that the test moves.
export async function startOrchardHost(options: OrchardOptions) {
  const kernelPorts = createKernelPorts();
  const clock = manualClock(0);

  // The thread of each step that ran, in order.
  const steps: string[] = [];
  const latest: { service: SecretsService | null } = { service: null };
  const storage = createMemoryStorage();

  const createParts = () => {
    const service = secrets.create({
      alsoKnown: new Set(),
      browsers: {
        isSessionOpen: () => Promise.resolve(true),
        sessionType: 'desk.session',
        returnURL: RETURN_URL,
      },
    });

    latest.service = service;

    const yard = createYard(steps);

    const mcp = createMCP({
      usableBy: ['owner', 'yard'],
      clock,
      returnURL: RETURN_URL,
      ...options.mcp,
    });

    const filesService = files.create({
      storage,
      threadType: THREAD_SUBJECT_TYPE,
      scrubBytes: (bytes) => bytes,
      uploads: [],
    });

    const threadsService = threads.create({
      capability: kernelPorts.capability,
      worker: 'assistant',
      isUserMessage: (id) => id === 'owner',
      operationsFor: () => ['what mcp brings'],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    return {
      yard,
      mcp,
      secretsService: service,
      threadsService,
      features: [mcp.feature, yard.feature] as const,
      services: [
        service,
        filesService,
        threadsService,
        buildSubjectsService('desk', ['session']),
      ] as const,
    };
  };

  const getService = (): SecretsService => {
    invariant(latest.service !== null, 'a secrets service was built');

    return latest.service;
  };

  const first = createParts();

  const network = withSecrets(
    {
      localOrigins: new Set<string>(),
      fetch: async (_pass, url, init) => {
        const site = options.findSite(new URL(url).hostname);

        if (site === undefined) {
          throw new Error(`no route to ${url}`);
        }

        const cut = Promise.withResolvers<Response>();

        init?.signal?.addEventListener('abort', () => {
          cut.reject(new Error('given up'));
        });

        const request = new Request(url, {
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
          body: init?.body ?? null,
        });

        const response = await Promise.race([cut.promise, site(request)]);

        // The end of a request ends its answer too, however far that came.
        const signal = init?.signal ?? new AbortController().signal;
        const body = response.body?.pipeThrough(new TransformStream(), { signal }) ?? null;

        return new Response(body, response);
      },
      connect: () => Promise.reject(new Error('the test opens no socket')),
    },
    {
      fetch: (...given) => getService().unsealing.fetch(...given),
      connect: (...given) => getService().unsealing.connect(...given),
    },
  );

  const running = {
    parts: first,
    host: await startTestHost({
      ports: kernelPorts,
      features: first.features,
      services: first.services,
      workers: 'running',
      network,
      scrubText: (text) => getService().scrubText(text),
      scrubPayload: (event) => getService().scrubPayload(event),
      ...(options.policy === undefined ? {} : { policy: options.policy }),
    }),
  };

  const you = () => running.host.capability();

  // As the browser that the session laptop is signed in with.
  const inBrowser = () =>
    running.host.capability(undefined, { cause: [{ type: 'desk.session', id: 'laptop' }] });

  const openThread = (threadID: string) =>
    running.host.host.writePorts((wired) =>
      running.parts.yard.work.open(wired, { id: threadID, cause: [] }),
    );

  await openThread('home');
  await openThread('task');
  await waitForQuiet();

  const advance = async (durationMs: number) => {
    clock.advance(durationMs);
    running.host.clock.advance(durationMs);

    await waitForQuiet();
  };

  return {
    you,
    steps,

    // Moves the time of the host and of the feature, and lets what fell due end.
    advance,

    // Waits a minute and starts a work, which lists each server that is due.
    lookAgain: async () => {
      await advance(60_000);
      await openThread(crypto.randomUUID());
      await waitForQuiet();
    },

    // Lets no file be stored from now on.
    breakStorage: storage.break,
    inBrowser,
    openThread,
    get host() {
      return running.host;
    },
    get parts() {
      return running.parts;
    },

    // The tools that the assistant could call now.
    listTools: () =>
      [...running.host.host.effects().keys()].filter(
        (name) => !/^(?:desk|files|kernel|mcp|secrets|threads|yard)\./u.test(name),
      ),
    readServers: async () => {
      const listed = await you().act('mcp.list-servers', {});

      return listed.kind === 'done' ? listed.value.servers : [];
    },

    // Connects a server at its own address and signs in to it, and lets what follows end. given changes
    // what the connect says.
    connectServer: async (name = 'orchard', given: Readonly<Record<string, unknown>> = {}) => {
      const connected = await you().actByName('mcp.connect', {
        server: name,
        url: `https://${name}.example/mcp`,
        signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
        ...given,
      });

      await inBrowser().act('mcp.find-sign-in', { server: name });

      const begun = await inBrowser().act('mcp.sign-in', { server: name });

      invariant(begun.kind === 'done', () => JSON.stringify([connected, begun]));

      await getService().finishSignIn({
        sessionID: 'laptop',
        state: new URL(begun.value.authorizeURL).searchParams.get('state') ?? '',
        code: 'code-1',
        error: null,
        issuer: 'https://accounts.example',
      });

      await waitForQuiet();

      return connected;
    },

    // The one card that waits, as the user sees it now.
    readCard: async () => {
      const listed = await you().act('kernel.questions', { state: 'open' });

      const [question] = listed.kind === 'done' ? listed.value : [];

      invariant(question?.description.kind === 'drawn', 'one card waits, drawn');

      return { questionID: question.id, seenDescriptionVersion: question.description.version };
    },

    // The messages that a thread got, as the log keeps them, the oldest first.
    readNews: async (threadID: string) => {
      const log = await running.host.readOpenedLog();

      return log.flatMap((event) => {
        const clear = deliveredSchema.safeParse(event.envelope.clear).data;

        return event.envelope.kind === 'threads.delivered' && clear?.threadID === threadID
          ? [
              {
                type: clear.type,
                value: payloadSchema.parse(JSON.parse(event.texts[0] ?? '')).value,
              },
            ]
          : [];
      });
    },

    // Ends what is under way, and starts nixie again on the same store.
    restart: async () => {
      running.parts = createParts();

      running.host = await running.host.restart(running.parts.features, running.parts.services);

      await waitForQuiet();
    },
  };
}

function createMemoryStorage() {
  const kept = new Map<string, Uint8Array>();

  const state = { isBroken: false };

  return {
    isInStore: false,
    break: () => {
      state.isBroken = true;
    },
    write: (key: string, bytes: Uint8Array) => {
      if (state.isBroken) {
        return Promise.reject(new Error('the disk is full'));
      }

      kept.set(key, bytes);

      return Promise.resolve();
    },
    read: (key: string) => Promise.resolve(kept.get(key) ?? null),
    remove: (key: string) => {
      kept.delete(key);

      return Promise.resolve();
    },
  };
}

interface YardScope extends Scope {
  readonly name: 'yard';
  readonly tables: object;
  readonly subjects: 'yard.job';
}

// A runner of threads whose steps only say that they ran.
function createYard(steps: string[]) {
  const kit = defineFeature<object>()({
    name: 'yard',
    subjects: { job: { shortIDPrefix: 'job', forget: 'plain' } },
    migrations: [],
    uses: {
      work: threads.runners.use<YardScope>({
        slots: 2,
        runStep: (step) => {
          steps.push(step.thread.id);

          return Promise.resolve();
        },
      }),
    },
  });

  return { feature: kit.feature({ operations: {} }), work: kit.uses.work };
}
