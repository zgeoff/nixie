import { files } from '@heynixie/files';
import { createOutsideStorage, encodeTestPicture } from '@heynixie/files/test-utils';
import type { ActionResult, Actor, Clock, Log, Policy, WiredRead } from '@heynixie/kernel';
import {
  buildSubjectsService,
  createTestPassNetwork,
  startTestHost,
} from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { Sites } from '@heynixie/secrets';
import { buildTestBrowsers, createTestAccounts } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createImages } from '../create-images.ts';
import { buildImagesSettings } from '../settings/build-images-settings.ts';
import type { Drawing, ImageProfile, ImageProvider, ImagesSettings } from '../types.ts';
import { createScriptedProvider } from './create-scripted-provider.ts';
import { createShelf } from './create-shelf.ts';
import { createStubPaid } from './create-stub-paid.ts';

const USER: Actor = { id: 'user', label: 'you' };
const ASSISTANT: Actor = { id: 'assistant', label: 'the assistant' };

const THREAD_WORK = [
  'images.draw',
  'images.import',
  'images.list',
  'images.read',
  'images.name',
  'images.pin',
  'images.unpin',
  'images.forget',
  'images.profiles',
] as const;

const USER_WORK = [
  ...THREAD_WORK,
  'images.read-settings',
  'images.change-settings',
  'files.open',
  'kernel.forget',
  'kernel.questions',
  'kernel.answer',
  'kernel.pause',
  'kernel.resume',
] as const;

const description = z.looseObject({ version: z.unknown(), kind: z.string() });
const question = z.object({ id: z.string(), description });
const questions = z.array(question);

interface Subject {
  readonly type: string;
  readonly id: string;
}

const made = z.object({ imageID: z.string(), fileID: z.string() });

// Images on the real kernel, files and secrets, with 2 providers that a test scripts. main is the
// default, and both are connected.
export async function startImagesHost(
  options: {
    readonly policy?: Policy;
    readonly connect?: readonly string[];
    readonly models?: ImageProvider['models'];
    readonly discovered?: readonly unknown[];

    // Where main's key may go, in the release that the host starts on.
    readonly keySites?: Sites;
  } = {},
) {
  const main = createScriptedProvider('main', 'Main Pictures');
  const second = createScriptedProvider('second', 'Second Pictures');
  const spending = createStubPaid();
  const outside = createOutsideStorage();

  const codeFiles = new Set<string>();

  // Each line that nixie logged, in order.
  const logged: Parameters<Log>[] = [];

  // Where main's key may go, in the release that the host runs now.
  const release = { keySites: options.keySites ?? main.provider.keySites };
  const keysSent: (string | null)[] = [];

  // Runs at each request, before the provider answers, so a test can fail one or act in between.
  const network = { at: (): Promise<void> => Promise.resolve() };
  const passNetwork = createTestPassNetwork().network;

  const clock: Clock = {
    now: () => running.host.clock.now(),
    sleep: (durationMs, signal) => running.host.clock.sleep(durationMs, signal),
  };

  const defaults: ImagesSettings = {
    defaultProfile: 'main',
    profiles: {
      main: buildProfile('main', 'model-a'),
      second: buildProfile('second', 'model-b'),
    },
  };

  const createParts = () => {
    const shelf = createShelf();

    const providers = [
      {
        ...main.provider,
        keySites: release.keySites,
        ...(options.models === undefined ? {} : { models: options.models }),
      },
      second.provider,
    ];

    const accounts = createTestAccounts(providers.map((provider) => provider.keySites));

    const resolve = async (
      wired: WiredRead,
      connectionID: string,
      grantID?: string,
    ): Promise<Drawing | null> => {
      const provider = providers.find((candidate) => candidate.id === connectionID);

      const key = await accounts.resolve(wired, connectionID, grantID);

      if (key === null || provider === undefined) {
        return null;
      }

      return {
        ...key,
        provider: provider.id,
        connectionID,
        draw: (request, context) => provider.draw(request, { ...context, secret: key.secret }),
      };
    };

    const images = createImages({
      drawing: {
        providers,
        describe: (_wired, id) =>
          Promise.resolve({
            providerID: id,
            label: id,
            origin: `https://${id}.test`,
            basis: id,
            uses: [],
          }),
        list: async (wired) => {
          const available = [];

          for (const provider of providers) {
            const active = await resolve(wired, provider.id);

            if (active !== null) {
              available.push({
                provider: provider.id,
                connectionID: provider.id,
                isStale: false,
                models: provider.id === 'main' ? (options.discovered ?? []) : [],
              });
            }
          }

          return available;
        },
        resolve: (wired, profile) =>
          profile.connectionID === undefined
            ? Promise.resolve(null)
            : resolve(wired, profile.connectionID),
        resolveQueued: (wired, provider, grantID) => resolve(wired, provider, grantID),
        quote: (price) =>
          price.dollars === null
            ? null
            : price.dollars + Math.max(0, price.references - price.included) * price.extra,
      },
      defaults,
      isOwner: (actor) => actor.id === USER.id,
      isCodeFile: (_wired, fileID) => Promise.resolve(codeFiles.has(fileID)),
      paid: spending.paid,
      readShortID: (wired, subject) => running.host.host.shortIDs.readShortID(subject, wired),
      resolveShortID: (wired, shortID) => running.host.host.shortIDs.resolve(shortID, wired),
      clock,
    });

    const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const filesService = files.create({
      storage: outside.storage,
      threadType: 'desk.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [{ types: ['image/png'], maxBytes: 1_000_000 }],
    });

    return {
      shelf,
      accounts,
      images,
      secretsService,
      features: [images.feature, shelf.feature, accounts.feature],
      services: [secretsService, filesService, buildSubjectsService('desk', ['thread'])],
    };
  };

  const first = createParts();
  const current = { parts: first };

  const running = {
    host: await startTestHost({
      features: first.features,
      services: first.services,
      actors: [USER, ASSISTANT],
      log: (...line) => {
        logged.push(line);
      },
      ...(options.policy === undefined ? {} : { policy: options.policy }),
      network: withSecrets(
        {
          localOrigins: new Set<string>(),
          fetch: async (pass, url, init) => {
            keysSent.push(new Headers(init?.headers).get('authorization'));

            await network.at();

            // It counts the request, so the kernel knows that one left.
            return passNetwork.fetch(pass, url, init);
          },
          connect: () => Promise.reject(new Error('the test opens no socket')),
        },
        {
          fetch: (...args) => current.parts.secretsService.unsealing.fetch(...args),
          connect: (...args) => current.parts.secretsService.unsealing.connect(...args),
        },
      ),
    }),
  };

  const act = (actor: Actor, cause: string | null, operation: string, input: unknown) => {
    const work = actor.id === USER.id ? [...USER_WORK] : [...THREAD_WORK];
    const threadsBehind = cause === null ? [] : [{ type: 'desk.thread', id: cause }];

    return running.host.host
      .capability(actor, work, { cause: threadsBehind })
      .actByName(operation, input);
  };

  const you = (operation: string, input: unknown) => act(USER, null, operation, input);

  const assistant = (operation: string, input: unknown) =>
    act(ASSISTANT, 'conversation', operation, input);

  const readMade = async (operation: string, input: unknown) => {
    const result = await assistant(operation, input);

    invariant(result.kind === 'done', `${operation} ended ${JSON.stringify(result)}`);

    return made.parse(result.value);
  };

  const connect = async (provider: string, key: string) => {
    const sites = provider === 'main' ? release.keySites : second.provider.keySites;

    await running.host.host.writePorts((wired) =>
      current.parts.accounts.connect(wired, { connectionID: provider, sites, value: key }),
    );
  };

  // Saves a file that came in a parcel, as a photo or as what a code run wrote.
  const writeFile = async (
    source: 'photo' | 'code',
    bytes: Uint8Array,
    threadID = 'conversation',
  ) => {
    const shelf = current.parts.shelf;

    const staged = await shelf.files.stage(
      { name: 'fence.png', mediaType: 'image/png', bytes },
      { action: { actor: ASSISTANT, cause: [{ type: 'desk.thread', id: threadID }] } },
    );

    const saved = await running.host.host.writePorts((wired) => shelf.save(wired, staged));

    if (source === 'code') {
      codeFiles.add(saved.fileID);
    }

    return saved;
  };

  for (const provider of options.connect ?? ['main', 'second']) {
    await connect(provider, `${provider}-key-1234`);
  }

  return {
    main,
    second,
    spending,
    outside,
    network,
    logged,

    // The authorization header of each request that left, in order.
    keysSent,
    you,
    assistant,
    connect,
    disconnect: (provider: string) =>
      running.host.host.writePorts((wired) => current.parts.accounts.disconnect(wired, provider)),
    inOtherThread: (operation: string, input: unknown) =>
      act(ASSISTANT, 'raking', operation, input),

    // Draws and returns the picture's IDs. Fails the test when nothing was drawn.
    draw: (input: object) => readMade('images.draw', input),
    import: (fileID: string) => readMade('images.import', { fileID }),

    writeFile,

    // Saves a picture that decodes, of the size asked.
    writePicture: async (source: 'photo' | 'code', width = 64, height = 48) => {
      const bytes = await encodeTestPicture({ width, height }, 'png');

      return writeFile(source, bytes);
    },

    // Saves profiles with their prices, which images.change-settings takes from nobody.
    seedProfiles: async (profiles: ImagesSettings['profiles']) => {
      const settings = buildImagesSettings(defaults);

      const saved = await running.host.write(current.parts.images.feature, (tx) =>
        settings.change(tx, { profiles }),
      );

      invariant(saved.kind === 'applied', `saving the profiles ended ${saved.kind}`);
    },
    forget: (subject: Subject) => you('kernel.forget', { subject }),

    // The ID that the assistant reads for a picture. Fails the test when it has none.
    readShortID: async (imageID: string) => {
      const shortID = await running.host.host.shortIDs.readShortID({
        type: 'images.image',
        id: imageID,
      });

      invariant(shortID !== null, `${imageID} has no short ID`);

      return shortID;
    },

    // What an action gave back. Fails the test when it isn't done.
    readValue: (result: ActionResult) => {
      invariant(result.kind === 'done', `the action ended ${JSON.stringify(result)}`);

      return result.value;
    },

    // The open cards, oldest first.
    readCards: async () => {
      const listed = await you('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the cards ended ${JSON.stringify(listed)}`);

      return questions.parse(listed.value);
    },
    approve: (card: z.infer<typeof question>) =>
      you('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
      }),

    // Starts again, as a new release does when it names other sites for main's key.
    restart: async (next: { readonly keySites?: Sites } = {}) => {
      release.keySites = next.keySites ?? release.keySites;
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features, current.parts.services);
    },
    crash: async () => {
      current.parts = createParts();

      running.host = await running.host.crash(current.parts.features, current.parts.services);
    },
    get host() {
      return running.host;
    },
    get images() {
      return current.parts.images;
    },
  };
}

function buildProfile(provider: string, model: string): ImageProfile {
  return {
    provider,
    connectionID: provider,
    model,
    dollars: { '1024x1024': 0.04, '1536x1024': 0.06, '1024x1536': 0.06 },
  };
}
