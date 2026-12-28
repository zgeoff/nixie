import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage, createShed } from '@heynixie/files/test-utils';
import { allowAll } from '@heynixie/kernel';
import type { Actor, Clock, SubjectRef } from '@heynixie/kernel';
import {
  buildSubjectsService,
  createTestPassNetwork,
  startTestHost,
} from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import type { PageMessage, Scene, ScreenMessage } from '@heynixie/screen-page';
import { screenMessage } from '@heynixie/screen-page';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { MIB } from '../constants.ts';
import { createScreens } from '../create-screens.ts';
import type { DrawingOptions } from '../draw/types.ts';
import { viewOutput } from '../operations/constants.ts';
import type { ScreensLimits, ScreensRead, SessionEnd } from '../types.ts';
import { createFakeLibrary } from './create-fake-library.ts';
import { createFakeRenderer } from './create-fake-renderer.ts';

const painted = z.object({ picture: z.string() });
const written = z.object({ widgetID: z.string() });
const added = z.object({ instanceID: z.string() });

const REACH = [
  'screens.view',
  'screens.switch',
  'screens.tap',
  'screens.list',
  'screens.read',
  'screens.show',
  'screens.set-idle',
  'screens.set-layout',
  'screens.place',
  'screens.save-layout',
  'screens.restore-layout',
  'screens.list-layouts',
  'screens.remove-layout',
  'screens.remove',
  'screens.write-widget',
  'screens.edit-widget',
  'screens.publish-widget',
  'screens.add-instance',
  'screens.set-inputs',
  'screens.send-to-page',
  'screens.list-widgets',
  'screens.read-widget',
  'screens.preview',
  'screens.preview-widget',
  'screens.add-package',
  'screens.retire',
  'screens.restore',
  'screens.forget-widget',
  'shed.paint',
  'files.open',
  'kernel.forget',
] as const;

interface TestSession {
  name: string;
  isLive: boolean;
  isOpen: boolean;
}

export interface ScreensHostOptions {
  readonly limits?: ScreensLimits;
  readonly startMs?: number;

  // false for a nixie without the images feature
  readonly hasImages?: boolean;

  // false for a nixie with no image that draws
  readonly hasRenderer?: boolean;

  // a real runtime, image and page to draw with
  readonly realRenderer?: Pick<DrawingOptions, 'image' | 'readPage'> & {
    readonly runtime: SandboxesOptions['runtime'];
  };
}

export interface TestWidget {
  readonly name?: string;
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly html?: string;
  readonly inputs?: Readonly<Record<string, unknown>>;
}

export interface TestTab {
  readonly screenID: string;

  // each message that nixie sent it, in order
  readonly received: readonly ScreenMessage[];

  // waits for a scene that fits, and gives it
  readonly waitForScene: (isWanted?: (scene: Scene) => boolean) => Promise<Scene>;
  readonly report: (message: PageMessage) => void;
  readonly close: () => void;
}

// A nixie with wall screens, files and one conversation, a wall screen that somebody signed in in the
// hall, and a browser of the user's on the desk.
export async function startScreensHost(options: ScreensHostOptions = {}) {
  const user: Actor = { id: 'owner', label: 'you' };
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const screen: Actor = { id: 'screen', label: 'a wall screen' };
  const stored = createOutsideStorage();

  // What the rules answer for one operation, by the end of its name: at first, a fetch for a page.
  const rules: { ruling: 'allow' | 'ask'; asksAbout: string } = {
    ruling: 'allow',
    asksAbout: 'page-data',
  };

  const outside = createTestPassNetwork();
  const judged: { operation: string; contacts: unknown }[] = [];
  const last: { writer: string | null; caller: string | null } = { writer: null, caller: null };

  // The origins that are no site on the internet, such as a machine at home.
  const privateSites = new Set<string>();

  const sessions = new Map<string, TestSession>([
    ['ses-hall', { name: 'Hallway tablet', isLive: true, isOpen: true }],
    ['ses-desk', { name: 'Desk browser', isLive: true, isOpen: true }],
  ]);

  const renderer = createFakeRenderer();
  const library = createFakeLibrary();
  const clocks: { host: Clock | null } = { host: null };

  const readClock = (): Clock => {
    invariant(clocks.host, 'the host runs');

    return clocks.host;
  };

  // The parts come before the host, so they reach its clock through this one.
  const clock: Clock = {
    now: () => readClock().now(),
    sleep: (delayMs, signal) => readClock().sleep(delayMs, signal),
  };

  // Fresh instances for each host, since each use binds to one running service.
  const createParts = () => {
    const filing = files.create({
      storage: stored.storage,
      userID: user.id,
      threadType: 'threads.thread',
      scrubBytes: (bytes) => bytes,
      opensUploads: (threadID) => threadID === 'conversation',
      uploads: [{ types: ['image/png'], maxBytes: MIB }],
    });

    const threading = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: () => ['screens.list'],
      isKindNamed: () => true,
      wakeLimit: { times: 100, tells: 'conversation' },
      giveFiles: filing.give,
    });

    const screens = createScreens({
      threadID: 'conversation',
      pickSessionID: (cause) => cause.find((one) => one.type === 'devices.session')?.id ?? null,
      screenActorID: screen.id,
      isSessionOpen: (_wired, id) => Promise.resolve(sessions.get(id)?.isOpen ?? false),
      isSessionLive: (_wired, id) => Promise.resolve(sessions.get(id)?.isLive ?? false),
      readDeviceName: (_wired, id) => Promise.resolve(sessions.get(id)?.name ?? null),
      readLastWriter: () => Promise.resolve(last.writer),
      readCallSession: () => Promise.resolve(last.caller),
      library: options.hasImages === false ? null : library,
      readShortID: (wired, subject) => running.host.host.shortIDs.readShortID(subject, wired),
      drawing:
        options.hasRenderer === false
          ? null
          : {
              image: options.realRenderer?.image ?? 'render:1',
              clock,
              readPage:
                options.realRenderer?.readPage ??
                (() => Promise.resolve({ script: 'draw()', styles: 'p {}' })),
            },
      packageRegistry: 'https://registry.npmjs.org',
      limits: options.limits ?? { projectBytes: 64 * MIB, totalBytes: 256 * MIB },

      // Stands in for the secrets service, which reads an address in its coded form too.
      scanText: (text, scan) =>
        scan.isAddress === true && decodeURIComponent(text).includes('sk-secret') ? 'found' : null,
      isPublicSite: (origin) => !privateSites.has(origin),
    });

    const bench = buildBench({});
    const shed = createShed();

    const drawing = sandboxes.create({
      runtime: options.realRenderer?.runtime ?? renderer.runtime,
      onFailure: () => {},
    });

    const devices = buildSubjectsService('devices', ['session']);

    return {
      bench,
      filing,
      screens,
      features: [screens.feature, bench.feature, shed.feature],
      services: [filing, threading, devices, drawing],
    };
  };

  const first = createParts();

  const testHost = await startTestHost({
    features: first.features,
    services: first.services,
    actors: [user, assistant, screen],
    policy: (_wired, action) => {
      judged.push({ operation: action.operation, contacts: action.impact.contacts });

      return rules.ruling === 'allow' || !action.operation.endsWith(rules.asksAbout)
        ? allowAll()
        : Promise.resolve({
            kind: 'ask',
            reason: { text: 'you are asked about this site', credits: [] },
          });
    },
    network: outside.network,
    startMs: options.startMs ?? Date.UTC(2030, 0, 1),
  });

  const running = { host: testHost, parts: first };

  clocks.host = testHost.clock;

  await testHost.host.writePorts((wired) =>
    first.bench.work.open(wired, { id: 'conversation', cause: [] }),
  );

  const actAs = (actor: Actor, cause: SubjectRef, name: string, input: unknown) =>
    running.host.host.capability(actor, REACH, { cause: [cause] }).actByName(name, input);

  const buildCaller = (actor: Actor, cause: SubjectRef) => ({
    act: (name: string, input: unknown = {}) => actAs(actor, cause, name, input),

    // Gives the value of a call that is done, and throws for any other end.
    run: async (name: string, input: unknown = {}): Promise<unknown> => {
      const result = await actAs(actor, cause, name, input);

      invariant(result.kind === 'done', `${name} ended ${JSON.stringify(result)}`);

      return result.value;
    },
  });

  const hall = buildCaller(screen, { type: 'devices.session', id: 'ses-hall' });
  const desk = buildCaller(user, { type: 'devices.session', id: 'ses-desk' });
  const conversation = buildCaller(assistant, { type: 'threads.thread', id: 'conversation' });

  const serve = () =>
    running.parts.screens.serve({
      read: (work) => running.host.host.readPorts(work),
      clock: running.host.clock,
    });

  const serving = { served: serve() };

  const openTab = async (sessionID: 'ses-hall' | 'ses-desk'): Promise<TestTab> => {
    const caller = sessionID === 'ses-hall' ? hall : desk;
    const received: ScreenMessage[] = [];

    const opened = await caller.run('screens.view');

    const value = viewOutput.parse(opened);

    const handlers = serving.served.view.open(value, {
      sessionID,
      send: (data) => {
        const message = screenMessage.parse(JSON.parse(String(data)));

        received.push(message);

        return true;
      },
      readWaitingBytes: () => 0,
      close: () => {},
    });

    const pickScene = () => received.findLast((message) => message.kind === 'scene')?.scene;

    return {
      screenID: value.screenID,
      received,
      waitForScene: (isWanted = () => true) =>
        waitFor(() => {
          const scene = pickScene();

          invariant(scene !== undefined && isWanted(scene), 'the scene came');

          return scene;
        }),
      report: (message) => {
        handlers.receive(JSON.stringify(message));
      },
      close: () => {
        handlers.closed();
      },
    };
  };

  const writeDraft = async (widget: TestWidget) => {
    const name = widget.name ?? 'Tides';

    const draft = await conversation.run('screens.write-widget', {
      name,
      manifest: widget.manifest ?? {},
      put: [{ path: 'index.html', text: widget.html ?? '<p>Tides</p>' }],
    });

    return { name, widgetID: written.parse(draft).widgetID };
  };

  return {
    hall,
    desk,
    conversation,
    sessions,
    last,

    // each call that the rules saw, with the sites that it says it reaches
    judged,
    rules,
    privateSites,

    // the sites that the pages fetch from
    outside,

    // the program that draws previews and unpacks packages
    renderer,

    // the images library that a preview is saved in
    library,
    openTab,
    advance: (durationMs: number) => {
      running.host.clock.advance(durationMs);
    },
    runWorker: (name: string) => running.host.runWorker(name),

    // Reads the store as the feature does.
    read: <T>(work: (tx: ScreensRead) => Promise<T>): Promise<T> =>
      running.host.read(running.parts.screens.feature, work),

    // One request of a frame, as the web server passes it on.
    readFrame: (path: string) =>
      serving.served.page.answer(path, { origin: 'https://nixie.example' }),

    // Paints a picture that the conversation may open.
    paint: async (): Promise<string> => {
      const value = await conversation.run('shed.paint', { subject: 'pond' });

      return painted.parse(value).picture;
    },

    // Writes the first revision of a widget with one page, which nobody published, and gives its ID.
    addDraft: async (widget: TestWidget = {}): Promise<string> => {
      const draft = await writeDraft(widget);

      return draft.widgetID;
    },

    // Writes a widget with one page, publishes it, and makes one instance of it.
    addWidget: async (widget: TestWidget = {}) => {
      const draft = await writeDraft(widget);

      const widgetID = draft.widgetID;

      await conversation.run('screens.publish-widget', { widgetID, revision: 1 });

      const instance = await conversation.run('screens.add-instance', {
        widgetID,
        name: `${draft.name} one`,
        inputs: widget.inputs ?? {},
      });

      return { widgetID, instanceID: added.parse(instance).instanceID };
    },

    // Gives a screen one region over all of it, called main, that shows the instance.
    fillScreen: async (screenID: string, instanceID: string) => {
      await conversation.run('screens.set-layout', {
        screenID,
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [{ region: 'main', column: 1, row: 1 }],
      });

      await conversation.run('screens.place', { screenID, region: 'main', instanceID });
    },

    // Draws a screen, and gives the file of its picture.
    previewScreen: async (screenID: string): Promise<string> => {
      const value = await conversation.run('screens.preview', { screenID });

      return painted.parse(value).picture;
    },

    // An older screen preview named what it drew, with no reference to the screen.
    writeOldPreview: async (target: SubjectRef) => {
      const file = await running.host.write(running.parts.filing.owner, async (tx) => {
        const subject = tx.newSubject('files.file');

        await tx.append({
          kind: 'files.staged',
          subject: { type: 'files.bytes', id: subject.id },
          clear: { atMs: tx.nowMs },
        });

        await tx.append({
          kind: 'files.saved',
          subject,
          references: [{ role: 'copies', target }],
          clear: {
            feature: 'screens',
            mediaType: 'image/png',
            ruleType: 'image/png',
            bytes: 8,
            atMs: tx.nowMs,
            threadIDs: [],
            isListed: false,
          },
          payload: { name: 'preview.png', key: '', durationMs: null },
        });

        return subject;
      });

      await seedStaleProjections(running.host.store);

      return file;
    },

    seedDamagedInstance: async (instanceID: string) => {
      const row = await running.host.read(running.parts.screens.feature, (tx) =>
        tx.db
          .selectFrom('screens_instances')
          .select('event_id')
          .where('instance_id', '=', instanceID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(running.host.store, row.event_id);
    },
    markIncomplete: (owner: 'screens' | 'files') =>
      seedStaleProjections(running.host.store, {
        owner,
        name: owner === 'screens' ? 'widgets' : 'files',
      }),

    // Forgets just the named file.
    forgetFile: (fileID: string) =>
      desk.run('kernel.forget', { subject: { type: 'files.file', id: fileID } }),

    // Signs a session out, as devices does.
    endSession: async (sessionID: string, how: SessionEnd) => {
      sessions.set(sessionID, { name: 'Ended', isLive: false, isOpen: false });

      await running.host.host.writePorts((wired) =>
        running.parts.screens.handleSessionEnd(wired, sessionID, how),
      );
    },

    // Every message of the conversation, in order.
    readMessages: async () => {
      const shown = await running.host.read(running.parts.bench.feature, (tx) =>
        running.parts.bench.work.readRecord(tx.wired, 'conversation', { limit: 100 }),
      );

      return shown.map((message) => ({
        from: message.from,
        value: message.value,
        wakes: message.wakesAtMs !== null,
      }));
    },
    readKind: (kind: string) => running.host.readKindPayloads(kind),

    // The sentence that Activity keeps of each call to the operation, newest first.
    readReceipts: async (operation: string) => {
      const page = await running.host.capability().act('kernel.activity', {});

      invariant(page.kind === 'done', () => `the activity read ended ${page.kind}`);

      return page.value.records
        .filter((record) => record.operation === operation)
        .map((record) => record.summary?.sentence);
    },
    restart: async () => {
      const parts = createParts();

      running.host = await running.host.restart(parts.features, parts.services);

      running.parts = parts;
      clocks.host = running.host.clock;
      serving.served = serve();
    },
  };
}
