import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { JsonObject } from '@heynixie/kernel';
import { screenMessage } from '@heynixie/screen-page';
import type { ScreenMessage } from '@heynixie/screen-page';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeStopHost } from '../loop/test-utils/make-stop-host.ts';
import type { HeldHost } from '../loop/test-utils/make-stop-host.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { openAnsweredThread } from '../test-utils/open-answered-thread.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import { readTestThread } from '../test-utils/read-test-thread.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openPublicNetwork } from './open-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { startImageAPIs } from './test-utils/start-image-apis.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

async function setupTest() {
  const stack = createTestStack();
  const apis = startImageAPIs();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-images-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await writeInstalledStore(folder);

  const scripted = buildScriptedProvider();
  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));

  const start = async () => {
    const started = await startTestNixie({
      config: { ...files, homeZone: 'UTC' },
      deps: {
        clock,
        ids: systemIDs,
        log: throwHookFailure,
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
        code: { runtime: createFakeCodeRuntime(runFakeLines).runtime, image: 'code-test' },
      },
      network: buildStandInNetwork(
        openPublicNetwork({ localOrigins: [], hostAddresses: [], deniedRanges: [] }),
        apis.standIns,
      ),
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    return started.nixie;
  };

  let nixie = await start();

  const held: HeldHost = { nixie };
  const stop = makeStopHost(held);

  stack.defer(stop);

  const act = async (operation: string, input: unknown) => {
    const result = await nixie.you.actByName(operation, input);

    invariant(result.kind === 'done', `${operation} ended ${JSON.stringify(result)}`);

    return result.value;
  };

  const connect = async (provider: string, key: string) => {
    const result = await nixie.you.act('models.connect', { provider, key, label: 'Pond' });

    invariant(result.kind === 'done', result.kind);

    const connectionID = result.value.connectionID;

    await act('models.allow', { connectionID, purpose: 'pictures' });

    const settings = await nixie.you.act('images.read-settings', {});

    invariant(settings.kind === 'done');

    const profiles = Object.fromEntries(
      Object.entries(settings.value.profiles).map(([name, profile]) => [
        name,
        profile.provider === provider ? { ...profile, connectionID } : profile,
      ]),
    );

    await act('images.change-settings', { profiles });

    return connectionID;
  };

  const openScreen = async () => {
    const hostCommands = nixie.host.capability(nixie.actors.host, ['devices.issue-operator-code']);

    const issued = await hostCommands.act('devices.issue-operator-code', {});

    invariant(issued.kind === 'done', 'nixie issued a code');

    const enrolled = await nixie.openCapability({ kind: 'signed-out' }).actByName('devices.enrol', {
      clientActionID: 'enrol',
      deviceName: 'desk',
      code: issued.value.code,
    });

    invariant(enrolled.kind === 'done', 'the browser is signed in');

    const sessionID = z.object({ sessionID: z.string() }).parse(enrolled.value).sessionID;

    const viewed = await nixie.youOn(sessionID).actByName('screens.view', {});

    invariant(viewed.kind === 'done', 'the browser has a screen');

    const screenID = z.object({ screenID: z.string() }).parse(viewed.value).screenID;

    return { sessionID, screenID, ...openView(screenID, sessionID) };
  };

  const openView = (screenID: string, sessionID: string) => {
    const received: ScreenMessage[] = [];

    const handlers = nixie.screens.view.open(
      { screenID },
      {
        sessionID,
        send: (data) => {
          const message: unknown = JSON.parse(String(data));

          received.push(screenMessage.parse(message));

          return true;
        },
        readWaitingBytes: () => 0,
        close: () => {},
      },
    );

    stack.defer(() => {
      handlers.closed();
    });

    return {
      received,
      waitForPath: () =>
        waitFor(() => {
          const scene = received.findLast((message) => message.kind === 'scene')?.scene;
          const path = scene?.layout?.regions[0]?.page?.path;

          invariant(path !== undefined, 'the page is there');

          return path;
        }),
    };
  };

  return {
    apis,
    act,
    connect,
    openThread: () => openAnsweredThread(nixie.you, scripted),
    readMessages: () => readTestMessages(nixie.you),

    // Gives the whole result, for an operation that refuses.
    actByName: (operation: string, input: unknown) => nixie.you.actByName(operation, input),

    rebuild: async () => {
      await stop();

      const store = await openInlineStore(files.dataPath, { log: throwHookFailure });

      try {
        await seedStaleProjections(store);
      } finally {
        await store.close();
      }

      nixie = await start();

      held.nixie = nixie;
    },

    // Signs a browser in and holds its screen open. Gives the screen's ID and each message it got.
    openScreen,

    // Shows the newest widget on the whole of a screen. Waits for the page there, and gives its address
    // below the web server's.
    showWidget: async () => {
      const screen = await openScreen();

      const screenID = screen.screenID;

      const listed = await act('screens.list-widgets', {});

      const widgetID = z.array(z.object({ widgetID: z.string() })).parse(listed)[0]?.widgetID;

      const thread = await readTestThread(nixie.you);

      invariant(thread !== null, 'the assistant publishes from a thread');

      // The assistant publishes, so a tap on the page that you place goes back to its thread.
      await nixie.host
        .capability(getTestAgent(nixie), ['screens.publish-widget'], {
          cause: thread.cause,
        })
        .actByName('screens.publish-widget', { widgetID, revision: 1 });

      const added = await act('screens.add-instance', { widgetID, name: 'Pond', inputs: {} });

      const region = { region: 'main', column: 1, row: 1 };

      await act('screens.set-layout', {
        screenID,
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [region],
      });

      await act('screens.place', {
        screenID,
        region: 'main',
        instanceID: z.object({ instanceID: z.string() }).parse(added).instanceID,
      });

      return {
        waitForPath: screen.waitForPath,
        reopen: () => openView(screen.screenID, screen.sessionID).waitForPath(),

        // Has the page send one event that wakes the assistant, and gives what the model reads of it.
        tap: async (): Promise<string> => {
          const before = scripted.requests.length;

          const shownID = await waitFor(() => {
            const scene = screen.received.findLast((message) => message.kind === 'scene')?.scene;
            const page = scene?.layout?.regions[0]?.page;

            invariant(page, 'the page is there');

            return page.shownID;
          });

          scripted.push({ text: 'Noted.' });

          await nixie.youOn(screen.sessionID).actByName('screens.tap', {
            shownID,
            region: 'main',
            name: 'refresh',
            wantsWake: true,
          });

          await waitFor(() => {
            expect(scripted.requests.length).toBeGreaterThan(before);
          });

          return JSON.stringify(scripted.requests.at(-1)?.messages.at(-1));
        },
      };
    },

    // One request of a page in a frame, as the web server passes it on.
    readFrame: (path: string) =>
      nixie.screens.page.answer(path, { origin: 'https://nixie.example' }),

    // Has the model use one tool in a thread, and gives back what the model reads of it.
    runTool: async (name: string, input: JsonObject) => {
      const before = scripted.requests.length;

      scripted.push({ toolUses: [{ name, input }] }, { text: 'Done.' });

      await postTestMessage(nixie.you, { message: 'A picture, please.' });

      const last = await waitFor(() => {
        expect(scripted.requests).toHaveLength(before + 2);

        return scripted.requests.at(-1)?.messages.at(-1);
      });

      return last?.role === 'result' ? last.text : '';
    },
    readImages: async () => {
      const listed = await act('images.list', { isForgotten: false });

      const listedImage = z.object({
        imageID: z.string(),
        fileID: z.string(),
        prompt: z.string().nullable(),
      });

      return z.object({ images: z.array(listedImage) }).parse(listed).images;
    },
    readCards: async () => {
      const listed = await act('kernel.questions', { state: 'open' });

      const value = z.object({ sentence: z.string(), fields: z.array(z.unknown()) });
      const description = z.object({ version: z.string(), value });

      return z.array(z.object({ id: z.string(), description })).parse(listed);
    },

    // Sends a photo in a message, and gives back its ID, the short one that the model reads there, and
    // the message's ID.
    sendPhoto: async () => {
      const bytes = await encodeTestPicture({ width: 40, height: 30 }, 'png');
      const made = await act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

      const file = z.object({ file: z.string() }).parse(made).file;

      await nixie.files.writeUpload(file, { name: 'fence.png', bytes });

      scripted.push({ text: 'A fine fence.' });

      const posted = await postTestMessage(nixie.you, { message: 'My fence.', files: [file] });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      const shown = await waitFor(() => {
        const found = /fle_\w+/u.exec(JSON.stringify(scripted.requests.at(-1)?.messages));

        expect(found).not.toBeNull();

        return found;
      });

      return {
        bytes,
        fileID: file,
        shortID: shown?.[0] ?? '',
        messageID: posted.value.messageID,
      };
    },
  };
}

test('it lets the assistant request permission on the chosen account and revoke only recordings', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('gemini', 'garden-morning');

  await ctx.runTool('recordings_change', { connectionID });

  const before = await ctx.act('recordings.read', {});
  const asked = await ctx.runTool('models_allow', { connectionID, purpose: 'recordings' });
  const [card] = await ctx.readCards();

  expect(before).toMatchObject({ connectionID, isConnected: false });
  expect(asked).toContain('approval');

  expect(card?.description.value).toMatchObject({
    sentence: expect.stringContaining('Pond (Google Gemini)'),
    fields: expect.arrayContaining([
      { label: 'Destination', value: 'https://generativelanguage.googleapis.com' },
      { label: 'Use', value: expect.stringContaining('entire audio file') },
    ]),
  });

  invariant(card !== undefined);

  await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  const during = await ctx.act('recordings.read', {});

  expect(during).toMatchObject({ connectionID, isConnected: true });

  await ctx.runTool('models_revoke', { connectionID, purpose: 'recordings' });

  const accounts = await ctx.act('models.read', {});

  expect(accounts).toMatchObject({ connections: [{ connectionID, permissions: ['pictures'] }] });
});

test.each([
  ['openai-key', 'openai'],
  ['gemini', 'google'],
  ['venice', 'sketch'],
])(
  'it stops after an authentication refusal from %s and marks the account',
  async (provider, profile) => {
    const ctx = await setupTest();
    const connectionID = await ctx.connect(provider, 'fern-sprig-rejected');

    if (profile === 'sketch') {
      await ctx.act('images.change-settings', {
        defaultProfile: profile,
        profiles: { [profile]: { provider, connectionID, model: 'z-image-turbo' } },
      });
    }

    await ctx.runTool('images_draw', { prompt: 'a dry stone wall', profile });

    const shown = await ctx.act('models.read', {});

    expect(shown).toMatchObject({ connections: [{ connectionID, state: 'key-refused' }] });
    expect(ctx.apis.requests).toHaveLength(1);
  },
);

test('it draws a picture and changes it without asking, once a provider is connected', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');
  await ctx.runTool('images_draw', { prompt: 'a heron at dawn' });

  const [heron] = await ctx.readImages();

  await ctx.runTool('images_draw', { prompt: 'a stormy sky', fromImageID: heron?.imageID ?? '' });

  const images = await ctx.readImages();

  expect({
    prompts: images.map((image) => image.prompt),
    requests: ctx.apis.requests.map((request) => [request.path, request.key]),
    cards: await ctx.readCards(),
  }).toStrictEqual({
    prompts: ['a stormy sky', 'a heron at dawn'],
    requests: [
      ['/v1/images/generations', 'Bearer pear-pear-pear-pear'],
      ['/v1/images/edits', 'Bearer pear-pear-pear-pear'],
    ],
    cards: [],
  });
});

test('it draws with the other provider when the assistant names its profile', async () => {
  const ctx = await setupTest();

  await ctx.connect('gemini', 'plum-plum-plum-plum');
  await ctx.runTool('images_draw', { prompt: 'a heron asleep', profile: 'google' });

  const images = await ctx.readImages();

  expect([images.map((image) => image.prompt), ctx.apis.requests]).toStrictEqual([
    ['a heron asleep'],
    [
      {
        path: '/v1beta/interactions',
        key: 'plum-plum-plum-plum',
        body: expect.stringContaining('a heron asleep'),
      },
    ],
  ]);
});

test('it shows the prices of sizes as well as resolutions when they differ on one account', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('openai-key', 'pool-gate-rafters');
  const models = await ctx.act('models.read', {});

  expect(models).toMatchObject({
    connections: [
      {
        connectionID,
        choices: [
          expect.objectContaining({
            purpose: 'pictures',
            rates: expect.arrayContaining([
              { unit: '1536x1024', dollars: 0.05 },
              { unit: '1K', dollars: 0.06 },
              { unit: '2K', dollars: 0.12 },
            ]),
          }),
        ],
      },
    ],
  });
});

test('it explains a disabled account on a drawing profile while another can draw', async () => {
  const ctx = await setupTest();
  const other = await ctx.connect('gemini', 'lily-cabin-thrush');
  const connectionID = await ctx.connect('gemini', 'pine-cedar-heather');

  const choice = { provider: 'gemini', model: 'gemini-3.1-flash-image' };

  await ctx.act('images.change-settings', {
    profiles: {
      google: { ...choice, connectionID },
      landscape: { ...choice, connectionID: other },
    },
    defaultProfile: 'landscape',
  });

  await ctx.act('models.revoke', { connectionID, purpose: 'pictures' });

  const input = { profile: 'google', prompt: 'a sparrow in the snow' };

  const told = await ctx.runTool('images_draw', input);

  expect(told).toContain('Allow pictures for this account');
  expect(told).not.toContain("isn't connected");
  expect(ctx.apis.requests).toStrictEqual([]);
});

test('it tells the assistant every profile with its model when the one it names has no provider', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');

  const told = await ctx.runTool('images_draw', { prompt: 'a heron asleep', profile: 'google' });

  expect(told).toBe(
    'The profile google can’t draw yet. Choose an account and allow pictures for it. The profiles are openai (gpt-image-2.6-flare, the default); google (gemini-nano-banana-3, unavailable).',
  );

  expect(ctx.apis.requests).toStrictEqual([]);
});

test('it opens a picture for you under the ID that the assistant reads', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');

  const told = await ctx.runTool('images_draw', { prompt: 'a heron at dawn' });

  const shortID = /"imageID":"(?<shortID>img_\w+)"/u.exec(told)?.groups?.['shortID'];

  const [heron] = await ctx.readImages();
  const read = await ctx.act('images.read', { imageID: shortID });

  expect(read).toMatchObject({ imageID: heron?.imageID, shortID });
});

test('it asks before a photo of yours leaves, and draws from it once you approve', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');

  const photo = await ctx.sendPhoto();

  await ctx.runTool('images_import', { fileID: photo.shortID });

  const [imported] = await ctx.readImages();

  await ctx.runTool('images_draw', { prompt: 'a cartoon', fromImageID: imported?.imageID ?? '' });

  const [card] = await ctx.readCards();

  const before = ctx.apis.requests.length;

  await ctx.act('kernel.answer', {
    questionID: card?.id,
    choice: 'approve',
    seenDescriptionVersion: card?.description.version,
  });

  await waitFor(() => {
    expect(ctx.apis.requests).toHaveLength(1);
  });

  expect(before).toBe(0);

  expect(card?.description.value.fields).toContainEqual(
    expect.objectContaining({
      label: 'Picture to change',
      file: { type: 'files.file', id: imported?.fileID },
    }),
  );
});

test('it edits a picture that a code run wrote without asking, whatever the code run was given', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');

  const photo = await ctx.sendPhoto();

  const ran = await ctx.runTool('code_run', {
    language: 'bash',
    program: 'draw out/chart.png',
    files: [{ path: 'fence.png', fileID: photo.shortID }],
  });

  const chart = /fle_\w+/u.exec(ran)?.[0] ?? '';

  await ctx.runTool('images_import', { fileID: chart });

  const [imported] = await ctx.readImages();

  await ctx.runTool('images_draw', { prompt: 'in blue', fromImageID: imported?.imageID ?? '' });

  const cards = await ctx.readCards();

  expect([cards, ctx.apis.requests.map((request) => request.path)]).toStrictEqual([
    [],
    ['/v1/images/edits'],
  ]);
});

test.each([
  {
    price: 'from the catalogue',
    model: 'gpt-image-2.6-flare',
    used: 0.06,
    unpriced: 0,
  },
  { price: 'that nobody has set', model: 'orchard-paint', used: 0, unpriced: 1 },
])('it draws at a price $price without asking, and shows it with the costs', async (row) => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('openai-key', 'pear-pear-pear-pear');

  await ctx.act('images.change-settings', {
    profiles: { openai: { connectionID, provider: 'openai-key', model: row.model } },
  });

  await ctx.runTool('images_draw', { prompt: 'a heron' });

  const images = await ctx.readImages();
  const cards = await ctx.readCards();
  const spending = await ctx.act('spending.read', {});

  const count = z.object({ day: z.number(), week: z.number(), month: z.number() });
  const paidTool = z.object({ tool: z.string(), used: count, unpriced: count });
  const tools = z.object({ tools: z.array(paidTool) }).parse(spending).tools;
  const drawing = tools.find((tool) => tool.tool === 'images.draw');

  expect({ prompts: images.map((image) => image.prompt), cards, drawing }).toStrictEqual({
    prompts: ['a heron'],
    cards: [],
    drawing: {
      tool: 'images.draw',
      used: { day: row.used, week: row.used, month: row.used },
      unpriced: { day: row.unpriced, week: row.unpriced, month: row.unpriced },
    },
  });
});

test('it shows a drawn picture on a page whose script names it by the ID that the assistant read', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');

  const drawn = await ctx.runTool('images_draw', { prompt: 'a heron at dawn' });

  const fileID = /fle_\w+/u.exec(drawn)?.[0] ?? '';

  await ctx.runTool('tool_search', { query: 'screens_write_widget' });

  const widget = {
    name: 'Heron',
    manifest: { images: [fileID] },
    put: [{ path: 'index.html', text: `<script>nixie.image('${fileID}')</script>` }],
  };

  const firstWrite = await ctx.runTool('screens_write_widget', widget);

  await ctx.runTool('screens_write_widget', widget);

  const screen = await ctx.showWidget();
  const path = await screen.waitForPath();
  const page = await ctx.readFrame(path);

  // Where the page's own script looks the name up.
  const address = new RegExp(`"${fileID}":"(?<address>[^"]+)"`, 'u').exec(String(page?.body));

  const folder = path.slice(0, path.indexOf('/'));

  const picture = await ctx.readFrame(`${folder}/${address?.groups?.['address'] ?? ''}`);

  expect({ firstWrite, mediaType: picture?.mediaType }).toStrictEqual({
    firstWrite: expect.stringContaining('The skill screens:widgets covers it.'),
    mediaType: 'image/png',
  });
});

test('it serves the widget and its copy at the same address after you forget the original image', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');
  await ctx.runTool('images_draw', { prompt: 'a heron at dawn' });

  const [heron] = await ctx.readImages();

  await ctx.act('screens.write-widget', {
    name: 'Heron',
    manifest: { images: [heron?.fileID ?? ''] },
    put: [{ path: 'index.html', text: '<p>Heron</p>' }],
  });

  const screen = await ctx.showWidget();
  const path = await screen.waitForPath();

  await ctx.act('images.forget', { imageID: heron?.imageID ?? '' });

  const folder = path.slice(0, path.indexOf('/'));

  const page = await ctx.readFrame(path);
  const picture = await ctx.readFrame(`${folder}/pictures/${heron?.fileID ?? ''}`);

  expect([page?.mediaType, picture]).toStrictEqual([
    'text/html; charset=utf-8',
    expect.objectContaining({ mediaType: 'image/png' }),
  ]);
});

test("it keeps a widget's copy of a drawn picture with the picture that you forget", async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'pear-pear-pear-pear');
  await ctx.runTool('images_draw', { prompt: 'a heron at dawn' });

  const [heron] = await ctx.readImages();

  const written = await ctx.act('screens.write-widget', {
    name: 'Heron',
    manifest: { images: [heron?.fileID ?? ''] },
    put: [{ path: 'index.html', text: '<p>Heron</p>' }],
  });

  await ctx.act('images.forget', { imageID: heron?.imageID ?? '' });

  const widgetID = z.object({ widgetID: z.string() }).parse(written).widgetID;

  const published = await ctx.actByName('screens.publish-widget', { widgetID, revision: 1 });

  expect(published.kind).toBe('done');
});

test("it keeps a widget's copy of an imported picture with the photo that you forget", async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhoto();

  await ctx.runTool('images_import', { fileID: photo.shortID });

  const [fence] = await ctx.readImages();

  const written = await ctx.act('screens.write-widget', {
    name: 'Fence',
    manifest: { images: [fence?.fileID ?? ''] },
    put: [{ path: 'index.html', text: '<p>Fence</p>' }],
  });

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: photo.fileID } });

  const widgetID = z.object({ widgetID: z.string() }).parse(written).widgetID;

  const published = await ctx.actByName('screens.publish-widget', { widgetID, revision: 1 });

  expect(published.kind).toBe('done');
});

test("it keeps a widget's copy of an imported picture with the message that brought its photo", async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhoto();

  await ctx.runTool('images_import', { fileID: photo.shortID });

  const [fence] = await ctx.readImages();

  const written = await ctx.act('screens.write-widget', {
    name: 'Fence',
    manifest: { images: [fence?.fileID ?? ''] },
    put: [{ path: 'index.html', text: '<p>Fence</p>' }],
  });

  await ctx.act('kernel.forget', {
    subject: { type: 'conversation.message', id: photo.messageID },
  });

  const remaining = await ctx.readImages();

  expect(remaining).toHaveLength(1);

  const widgetID = z.object({ widgetID: z.string() }).parse(written).widgetID;

  const published = await ctx.actByName('screens.publish-widget', { widgetID, revision: 1 });

  expect(published.kind).toBe('done');
});

test('it serves the published copy of a photo after its message is forgotten and replayed', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhoto();

  const written = await ctx.act('screens.write-widget', {
    name: 'Fence',
    manifest: { images: [photo.fileID] },
    put: [{ path: 'index.html', text: `<img src="pictures/${photo.fileID}">` }],
  });

  await ctx.act('kernel.forget', {
    subject: { type: 'conversation.message', id: photo.messageID },
  });

  const widgetID = z.object({ widgetID: z.string() }).parse(written).widgetID;

  const shown = await ctx.showWidget();

  await ctx.rebuild();

  const path = await shown.reopen();

  const [ticket] = path.split('/');
  const picturePath = `pictures/${photo.fileID}`;

  const messages = await ctx.readMessages();
  const widgets = await ctx.act('screens.list-widgets', {});
  const page = await ctx.readFrame(path);
  const picture = await ctx.readFrame(`${ticket}/${picturePath}`);

  expect(messages.value).toContainEqual(
    expect.objectContaining({ messageID: photo.messageID, text: null }),
  );

  expect(widgets).toMatchObject([{ widgetID, publishedRevision: 1 }]);
  expect(page?.body).toContain(`<img src="${picturePath}">`);

  expect(picture).toStrictEqual({
    mediaType: 'image/png',
    body: Uint8Array.from(photo.bytes),
  });
});

test('it keeps a photo that you sent on a screen with the message that you forget', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhoto();
  const screen = await ctx.openScreen();

  await ctx.act('screens.set-idle', {
    screenID: screen.screenID,
    blocks: [{ fileID: photo.fileID }],
  });

  const readIdle = () =>
    screen.received.findLast((message) => message.kind === 'scene')?.scene.idle;

  const before = await waitFor(() => {
    const idle = readIdle();

    expect(idle).toHaveLength(1);

    return idle;
  });

  await ctx.act('kernel.forget', {
    subject: { type: 'conversation.message', id: photo.messageID },
  });

  expect(readIdle()).toStrictEqual(before);
  expect(before).toStrictEqual([expect.objectContaining({ kind: 'picture' })]);
});

test('it offers the assistant no drawing until a provider is connected', async () => {
  const ctx = await setupTest();
  const refused = await ctx.runTool('images_draw', { prompt: 'a heron' });

  expect(refused).toContain('images_draw is a deferred tool that no search has loaded');
  expect(ctx.apis.requests).toStrictEqual([]);
});

test('it lists a photo on a screen by the ID that the assistant reads in the message', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhoto();
  const screen = await ctx.openScreen();

  await ctx.act('screens.show', { screenID: screen.screenID, fileID: photo.fileID });

  const listed = await ctx.runTool('screens_list', {});

  expect(listed).toContain(`"fileID":{"file":"${photo.shortID}"`);
});

test('it names the instance of a tap by the ID that the assistant reads in the list', async () => {
  const ctx = await setupTest();

  await ctx.openThread();

  await ctx.act('screens.write-widget', {
    name: 'Fence',
    manifest: {},
    put: [{ path: 'index.html', text: '<p>Fence</p>' }],
  });

  const shown = await ctx.showWidget();
  const heard = await shown.tap();
  const listed = await ctx.runTool('screens_list_widgets', {});

  const instanceID = /wdi_\w+/u.exec(listed)?.[0] ?? 'none';

  expect(heard).toContain(`(instance ${instanceID}, revision 1)`);
});

test('it draws and edits at Venice, refusing unsupported inputs before sending them', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('venice', 'orchard-picture-key');

  await ctx.act('images.change-settings', {
    defaultProfile: 'draw',
    profiles: {
      draw: { connectionID, provider: 'venice', model: 'z-image-turbo' },
      edit: { connectionID, provider: 'venice', model: 'firered-image-edit' },
    },
  });

  await ctx.runTool('images_draw', { prompt: 'a mountain' });

  const [mountain] = await ctx.readImages();

  const fromImageID = mountain?.imageID ?? '';

  const wrong = await ctx.runTool('images_draw', { profile: 'edit', prompt: 'a sunset' });
  const refused = await ctx.runTool('images_draw', { prompt: 'snow', fromImageID });

  const many = await ctx.runTool('images_draw', {
    profile: 'edit',
    prompt: 'a forest',
    fromImageID,
    referenceImageIDs: [fromImageID, fromImageID, fromImageID],
  });

  await ctx.runTool('images_draw', { profile: 'edit', prompt: 'a cloudy sky', fromImageID });

  expect(wrong).toContain('needs a picture');
  expect(refused).toContain('words alone');
  expect(many).toContain('at most 2');

  expect(ctx.apis.requests.map((request) => [request.path, request.key])).toStrictEqual([
    ['/api/v1/image/generate', 'Bearer orchard-picture-key'],
    ['/api/v1/image/edit', 'Bearer orchard-picture-key'],
  ]);

  const savedImages = await ctx.readImages();

  expect(savedImages.map((image) => image.prompt)).toStrictEqual(['a cloudy sky', 'a mountain']);
});

test('it lists generation and editing limits together in drawing settings', async () => {
  const ctx = await setupTest();
  const settings = await ctx.act('images.read-settings', {});

  const models = expect.arrayContaining([
    expect.objectContaining({
      model: 'z-image-turbo',
      generate: true,
      edit: false,
      maxReferences: 0,
    }),
    expect.objectContaining({
      model: 'firered-image-edit',
      generate: false,
      edit: true,
      maxReferences: 2,
    }),
  ]);

  expect(settings).toMatchObject({
    providers: expect.arrayContaining([
      { id: 'venice', name: 'Venice', isConnected: false, models },
    ]),
  });
});

test('it counts an extra Venice reference in the price and sends it with the source', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('venice', 'cedar-picture-key');

  await ctx.act('images.change-settings', {
    defaultProfile: 'draw',
    profiles: {
      draw: { connectionID, provider: 'venice', model: 'z-image-turbo' },
      edit: { connectionID, provider: 'venice', model: 'flux-2-max-edit' },
    },
  });

  await ctx.runTool('images_draw', { prompt: 'a river' });
  await ctx.runTool('images_draw', { prompt: 'a pine forest' });

  const [forest, river] = await ctx.readImages();

  await ctx.runTool('images_draw', {
    profile: 'edit',
    prompt: 'plant pines along the river',
    fromImageID: river?.imageID ?? '',
    referenceImageIDs: [forest?.imageID ?? ''],
  });

  const spending = await ctx.act('spending.read', {});

  const cost = z.object({ tool: z.string(), used: z.object({ day: z.number() }) });
  const tools = z.object({ tools: z.array(cost) }).parse(spending).tools;

  expect(tools.find((item) => item.tool === 'images.draw')?.used.day).toBeCloseTo(0.1745, 6);
  expect(ctx.apis.requests.at(-1)?.path).toBe('/api/v1/image/multi-edit');
});

test('it edits with a manually configured Venice editor outside the catalogue', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect('venice', 'dawn-drawing-key');

  await ctx.act('images.change-settings', {
    defaultProfile: 'draw',
    profiles: {
      draw: { connectionID, provider: 'venice', model: 'z-image-turbo' },
      edit: { connectionID, provider: 'venice', model: 'watercolour-edit', editReferences: 1 },
    },
  });

  await ctx.runTool('images_draw', { prompt: 'a river' });

  const [river] = await ctx.readImages();

  await ctx.runTool('images_draw', {
    profile: 'edit',
    prompt: 'add a boat',
    fromImageID: river?.imageID ?? '',
  });

  expect(ctx.apis.requests.at(-1)?.path).toBe('/api/v1/image/edit');
});

test('it discovers image models at connected providers and sends each its own shape and resolution', async () => {
  const ctx = await setupTest();

  await ctx.connect('openai-key', 'drawing-green-key');
  await ctx.connect('gemini', 'drawing-brown-key');

  await waitFor(async () => {
    const settings = await ctx.act('images.read-settings', {});

    expect(JSON.stringify(settings)).toContain('gpt-image-orchard');
    expect(JSON.stringify(settings)).toContain('gemini-nano-banana-orchard');
  });

  await ctx.runTool('images_draw', { prompt: 'a reef', aspectRatio: '16:9', resolution: '2K' });

  await ctx.runTool('images_draw', {
    profile: 'google',
    prompt: 'a shelf',
    aspectRatio: '9:16',
    resolution: '2K',
  });

  expect(ctx.apis.requests[0]?.body).toContain('2048x1152');
  expect(ctx.apis.requests[1]?.body).toContain('"aspect_ratio":"9:16"');
  expect(ctx.apis.requests[1]?.body).toContain('"image_size":"2K"');
});
