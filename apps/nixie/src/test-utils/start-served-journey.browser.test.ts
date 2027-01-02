import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { KEY_TABLES } from '@heynixie/events';
import { field } from '@heynixie/kernel';
import { buildMessagesStream, serveScriptedModelAPI } from '@heynixie/model-provider/test-utils';
import { createTestCertificate } from '@heynixie/network/test-utils';
import {
  COPY_FILES,
  openSqliteStore,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { writeStoredNote } from '../notebook/test-utils/write-stored-note.ts';
import type { TestNote } from '../notebook/test-utils/write-test-note.ts';
import { RESULTS_KEPT_MS } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startModelHost } from '../start/test-utils/start-model-host.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { getTestAgent } from './get-test-agent.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney } from './start-served-journey.ts';
import { startStreamCounter } from './start-stream-counter.ts';
import type { StreamCounter } from './start-stream-counter.ts';
import { writeGardenWebClientBuild } from './write-garden-web-client-build.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';
import { writeJourneyStore } from './write-journey-store.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

interface StartedOn {
  readonly served: InstalledStore;
  readonly model: JourneyModel | null;
  readonly webDir: string;
}

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-web-journey-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  // A restart replaces the server under open tabs, so its stop belongs below those tabs too.
  const running = new AsyncDisposableStack();

  registerTestCleanup(() => running.disposeAsync());

  const starts = new Map<ServedJourney, StartedOn>();

  const store = await writeJourneyStore(folder);

  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  // Whether the code runtime refuses to destroy a sandbox now.
  const runtime = { refusesDestroys: false };

  return {
    clock,
    store,
    runtime,

    // A page shows nothing of its own until the status is read, and a pause shows a banner over it.
    waitForRunningPage: async (page: Awaited<ReturnType<typeof openBrowserPage>>) => {
      await page.waitForSelector(
        'body:not(:has(section[aria-label="nixie is paused"])) main :is(textarea:enabled, h1)',
      );

      return page.waitForText('Yap');
    },
    copiesFolder: join(folder, 'request-copies'),
    writeModel: (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns, running),

    // Writes a picture of 2 by 2 red dots as a BMP, and returns its path.
    writeBitmap: async (name: string): Promise<string> => {
      const path = join(folder, name);
      const bytes = Buffer.alloc(70);

      bytes.write('BM');
      bytes.writeUInt32LE(70, 2);
      bytes.writeUInt32LE(54, 10);
      bytes.writeUInt32LE(40, 14);
      bytes.writeInt32LE(2, 18);
      bytes.writeInt32LE(2, 22);
      bytes.writeUInt16LE(1, 26);
      bytes.writeUInt16LE(24, 28);
      bytes.fill(Buffer.from([0, 0, 255]), 54, 60);
      bytes.fill(Buffer.from([0, 0, 255]), 62, 68);

      await writeFile(path, bytes);

      return path;
    },

    // Writes a tenth of a second of silence as a WAV, and returns its path.
    writeSilence: async (name: string): Promise<string> => {
      const path = join(folder, name);
      const bytes = Buffer.alloc(844, 128);

      bytes.write('RIFF');
      bytes.writeUInt32LE(836, 4);
      bytes.write('WAVEfmt ', 8);
      bytes.writeUInt32LE(16, 16);
      bytes.writeUInt16LE(1, 20);
      bytes.writeUInt16LE(1, 22);
      bytes.writeUInt32LE(8000, 24);
      bytes.writeUInt32LE(8000, 28);
      bytes.writeUInt16LE(1, 32);
      bytes.writeUInt16LE(8, 34);
      bytes.write('data', 36);
      bytes.writeUInt32LE(800, 40);

      await writeFile(path, bytes);

      return path;
    },

    // Writes bytes that no player can decode, and returns their path.
    writeNoise: async (name: string): Promise<string> => {
      const path = join(folder, name);

      await writeFile(path, 'this holds no sound');

      return path;
    },
    writeNote: (note: TestNote) => writeStoredNote(store, clock, note),

    // The ID of the action that posted the one message of the conversation.
    readPostID: async (client: ReturnType<ServedJourney['client']>): Promise<string> => {
      const activity = await client.act('kernel.activity', { newestFirst: true, limit: 50 });

      invariant(activity.kind === 'done', 'nixie lists what it did');

      const post = activity.value.records.find(
        (record) => record.operation === 'conversation.send',
      );

      invariant(post !== undefined, 'nixie recorded the post');

      return post.id;
    },

    // Moves time on in steps that each use the page's session, which ends after 30 days unused.
    advanceSignedIn: async (
      page: Awaited<ReturnType<typeof openBrowserPage>>,
      durationMs: number,
    ): Promise<void> => {
      const stepMs = 28 * 24 * 60 * 60 * 1000;

      for (let leftMs = durationMs; leftMs > 0; leftMs -= stepMs) {
        clock.advance(Math.min(leftMs, stepMs));

        const status = await page.view.evaluate(`fetch('/rpc/session/current', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-nixie-client': 'test' },
          body: JSON.stringify({ json: {} }),
        }).then((response) => response.status)`);

        invariant(status === 200, `the session answered ${String(status)}`);
      }
    },
    readTexts: readModelRequestTexts,

    openHTTP2Page: async (served: Pick<ServedJourney, 'url' | 'issueCode'>, path = '/') => {
      const certificate = await createTestCertificate(['localhost']);

      const counter = startStreamCounter(served.url, certificate);

      registerTestCleanup(counter.stop);

      const page = await openBrowserPage(counter.url, served.issueCode);

      await page.view.cdp('Security.setIgnoreCertificateErrors', { ignore: true });

      registerTestCleanup(async () => {
        await page.view.cdp('Security.setIgnoreCertificateErrors', { ignore: false });
      });

      await page.view.navigate(counter.url + path);

      const protocol = await page.view.evaluate(
        "performance.getEntriesByType('navigation')[0].nextHopProtocol",
      );

      expect(protocol).toBe('h2');

      return page;
    },

    // Puts a server in front of nixie that counts the live streams a browser holds.
    countStreams: (served: ServedJourney): StreamCounter => {
      const counter = startStreamCounter(served.url);

      registerTestCleanup(counter.stop);

      return counter;
    },

    // A scripted model whose code runs on a fake runtime, so the test needs no Docker.
    writeCodeModel: (turns: readonly JourneyTurn[]): Promise<JourneyModel> => {
      const fake = createFakeCodeRuntime(runFakeLines);

      fake.at = (moment) =>
        moment === 'destroy' && runtime.refusesDestroys
          ? Promise.reject(new Error('the runtime is busy'))
          : Promise.resolve();

      return writeJourneyModel(folder, turns, running, { code: fake.runtime });
    },

    // Copies the installed store and restores the copy beside it, with the same root key.
    restore: async (): Promise<InstalledStore> => {
      const opened = await openSqliteStore(store.dataPath, {
        log: throwHookFailure,
      });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      const close = registerTestCleanup(() => opened.store.close());
      const copyFolder = join(folder, 'copy');

      await writeStoreCopy(opened.store, {
        folder: copyFolder,
        copyID: 'copy',
        takenAtMs: Date.UTC(2026, 11, 16, 12),
        apart: KEY_TABLES,
      });

      await close();

      const dataPath = join(folder, 'restored.db');

      const joined = await restoreStoreCopy({
        dataPath: join(copyFolder, COPY_FILES.data),
        apartPath: join(copyFolder, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: dataPath,
      });

      invariant(joined.kind === 'joined', `the restore ended ${joined.kind}`);

      return { dataPath, rootKeyPath: store.rootKeyPath };
    },

    // Connects an account that listens to recordings, on the Recordings page that is open.
    connectListener: async (page: Awaited<ReturnType<typeof openBrowserPage>>): Promise<void> => {
      const provider = 'li[aria-label="Google Gemini"]';
      const allow = `${provider} input[aria-label="Allow recordings"]`;

      await page.openSummary('Connect an account');
      await page.waitForSelector(`${provider} button`);
      await page.view.scrollTo(`${provider} button`);
      await page.view.click(`${provider} button`);
      await page.waitForSelector(`${provider} input[type=password]`);
      await page.writeField(`${provider} form input`, 'Potting shed');
      await page.writeField(`${provider} input[type=password]`, 'pear-pear-pear-pear');
      await page.view.scrollTo(allow);
      await page.view.click(allow);

      await page.updateOption(
        `${provider} div:has(> label input[aria-label="Allow recordings"]) select`,
        'gemini-3.8-flash',
      );

      await page.clickButton('Save the key');
      await page.waitForText('The assistant can answer questions about recordings you attach.');
    },

    // Serves the web client from a new nixie whose settings name no model. Its shed is a provider
    // that gives the answer once it holds a key.
    startNew: async (answer: string) => {
      const shed = serveScriptedModelAPI([
        buildMessagesStream({ blocks: [{ type: 'text', text: answer }], stopReason: 'end_turn' }),
      ]);

      registerTestCleanup(() => shed.stop());

      const host = await startModelHost({
        runtime: setupProcessSandboxes(),
        baseURL: shed.baseURL,
        shedURL: `${shed.baseURL}/shed`,
        isNew: true,
        webDir: await writeWebClientBuild(folder),
      });

      return { ...host, requests: shed.requests };
    },

    // Serves the web client's build beside the API, on the installed store unless the test names
    // another.
    // A null model starts a nixie with none.
    start: async (
      model: JourneyModel | null,
      served: InstalledStore = store,
      webEntry?: 'test-utils/start-garden-web.tsx',
    ) => {
      const writeClientBuild =
        webEntry === undefined ? writeWebClientBuild : writeGardenWebClientBuild;

      const webDir = await writeClientBuild(folder);

      const started = await startServedJourney(served, 0, {
        clock,
        ...(model === null ? {} : { model }),
        webDir,
      });

      running.defer(async () => {
        await started.stop();
      });

      starts.set(started, { served, model, webDir });

      return started;
    },

    // Stops nixie, and starts it again on the same store, model and port.
    restart: async (stopped: ServedJourney) => {
      const startedOn = starts.get(stopped);

      invariant(startedOn !== undefined, 'the test started this nixie');

      await stopped.stop();

      const started = await startServedJourney(startedOn.served, stopped.port, {
        clock,
        ...(startedOn.model === null ? {} : { model: startedOn.model }),
        webDir: startedOn.webDir,
      });

      running.defer(async () => {
        await started.stop();
      });

      starts.set(started, startedOn);

      return started;
    },
  };
}

test('it pauses nixie from session controls and offers resume on the page', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  const running = await ctx.waitForRunningPage(page);

  expect(running).not.toInclude('Pause nixie');

  await page.clickButton('Session controls');
  await page.clickButton('Pause nixie');
  await page.waitForSelector('button[aria-label="Session controls"][aria-expanded=false]');

  const paused = await page.waitForText('nixie is paused since');

  await page.clickButton('Resume nixie');

  const resumed = await ctx.waitForRunningPage(page);

  expect({
    paused: /nixie is paused since .+\./u.test(paused),
    offersPause: paused.includes('Pause nixie'),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ paused: true, offersPause: false, isBannerGone: true });
});

test('it shows a pause and a resume that another device makes while the window is minimized, with no reload', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await ctx.openHTTP2Page(served);

  await page.signIn();
  await ctx.waitForRunningPage(page);

  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await page.hide();
  await laptop.act('kernel.pause', {});

  const paused = await page.waitForText('nixie is paused since');

  await laptop.act('kernel.resume', {});

  const resumed = await ctx.waitForRunningPage(page);

  await page.show();

  expect({
    isPaused: paused.includes('nixie is paused since'),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ isPaused: true, isBannerGone: true });
});

test('it says a restore paused nixie, that approvals will be asked again, and resumes it', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const restored = await ctx.restore();
  const served = await ctx.start(model, restored);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  const paused = await page.waitForText(
    'Approvals you gave before the restore will be asked again.',
  );

  await page.clickButton('Resume nixie');

  const resumed = await ctx.waitForRunningPage(page);

  expect({
    paused: /nixie is paused by a restore since .+\./u.test(paused),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ paused: true, isBannerGone: true });
});

test('it offers only the resume of all of nixie in a restored store that was paused before its copy', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const first = await ctx.start(model);
  const enrolled = await first.enrol('Laptop');

  await first.client(enrolled.token).act('kernel.pause', {});
  await first.stop();

  const restored = await ctx.restore();
  const served = await ctx.start(model, restored);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.waitForText('nixie is paused by a restore');
  await page.openSummary('Options');

  const shown = await page.waitForText('\nStop');

  await page.clickButton('Resume nixie');

  const resumed = await ctx.waitForRunningPage(page);

  expect({
    resumes: shown.split('\n').filter((line) => line.startsWith('Resume')),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ resumes: ['Resume nixie'], isBannerGone: true });
});

test('it keeps trying the pause while nixie is stopped, and finishes it once nixie is back', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.clickButton('Session controls');
  await page.waitForButton('Pause nixie');
  await served.stop();
  await page.clickButton('Pause nixie');
  await page.waitForText('nixie has not answered. Trying again…');
  await ctx.restart(served);

  const shown = await page.waitForText('Resume nixie');

  expect(shown).not.toInclude('nixie has not answered.');
});

test('it keeps trying the resume while nixie is stopped, and finishes it once nixie is back', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  await served.client(enrolled.token).act('kernel.pause', {});
  await page.signIn();
  await page.waitForText('Resume nixie');
  await served.stop();
  await page.clickButton('Resume nixie');
  await page.waitForText('nixie has not answered. Trying again…');
  await ctx.restart(served);

  const shown = await ctx.waitForRunningPage(page);

  expect(shown).not.toInclude('nixie has not answered.');
});

test('it shows you, in Chrome on the served web client, the reply the model gives after its tool call', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_sweet_peas',
          name: 'notebook_write',
          input: { title: 'Sweet peas', body: 'The sweet peas grow by the fence.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I noted the sweet peas.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('I grow sweet peas by the fence.');

  const shown = await page.waitForText('I noted the sweet peas.');
  const laptop = await served.enrol('Laptop');
  const notes = await served.client(laptop.token).act('notebook.list', {});

  expect({
    isYoursShown: shown.includes('I grow sweet peas by the fence.'),
    titles: notes.kind === 'done' ? notes.value.notes.map((note) => note.title) : [],
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
  }).toStrictEqual({
    isYoursShown: true,
    titles: ['Sweet peas'],
    result: [expect.stringContaining('"version":1')],
  });
});

test('it switches between the formatted script and its exact input without changing the result', async () => {
  const ctx = await setupTest();

  const code = 'const copies=await Promise.resolve(6);return copies*2';

  const model = await ctx.writeModel([
    () => ({
      blocks: [{ type: 'tool_use', id: 'toolu_print', name: 'execute', input: { code } }],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'You need twelve sheets.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('How many sheets for six two-page proofs?');
  await page.waitForText('You need twelve sheets.');
  await page.view.click('[aria-label="Conversation"] button[aria-label^="How "]');
  await page.clickButton('1 tool call');
  await page.waitForText('Run a script → done');

  const input = 'dialog[open] section:has(h3):has(pre)';

  const readCode = (): Promise<unknown> =>
    page.view.evaluate(`document.querySelector('${input} pre').textContent`);

  const readResult = (): Promise<unknown> =>
    page.view.evaluate(
      `[...document.querySelectorAll('dialog[open] section')].find((section) => section.firstElementChild.textContent === 'Result').innerText`,
    );

  // The formatter can load before the next browser call.
  await page.view.evaluate(`(() => {
    const observer = new MutationObserver(() => {
      const shown = document.querySelector('${input} pre');
      if (shown !== null) {
        globalThis.firstScript = shown.textContent;
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector('dialog[open]'), { childList: true, subtree: true });
  })()`);

  await page.clickButton('Run a script → done');
  await page.waitForSelector(`${input} pre`);

  const result = await readResult();
  const firstScript: unknown = await page.view.evaluate('globalThis.firstScript');

  expect(firstScript).toBe(code);

  await page.waitForText('Show original');

  const words: unknown = await page.view.evaluate(`document.querySelector('${input}').innerText`);
  const formatted = await readCode();

  const layout = await page.view.evaluate(`(() => {
    const source = document.querySelector('${input} pre');
    const inputTitle = [...document.querySelectorAll('dialog[open] section')].find((section) => section.firstElementChild.textContent === 'Input').firstElementChild;
    const result = [...document.querySelectorAll('dialog[open] section')].find((section) => section.firstElementChild.textContent === 'Result').querySelector('pre');
    const hasGap = (label, value) =>
      value.getBoundingClientRect().top > label.getBoundingClientRect().bottom;
    return {
      fits: source.scrollWidth <= source.clientWidth,
      afterInput: hasGap(inputTitle, inputTitle.nextElementSibling),
      afterResultLabel: hasGap(result.closest('section').firstElementChild, result),
    };
  })()`);

  expect(words).toInclude('Show original');

  expect(formatted).toMatch(
    /const copies =\s+await Promise\.resolve\(\s*6,?\s*\);\nreturn copies \* 2;/u,
  );

  expect(layout).toStrictEqual({ fits: true, afterInput: true, afterResultLabel: true });

  await page.clickButton('Show original');
  await page.waitForText('Show formatted');

  const original = { code: await readCode(), result: await readResult() };

  await page.clickButton('Show formatted');
  await page.waitForText('Show original');

  const restored = { code: await readCode(), result: await readResult() };

  expect({ original, restored }).toStrictEqual({
    original: { code, result },
    restored: { code: formatted, result },
  });
});

test('it shows the exact saved model request beside the reply in a served ordinary thread', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [{ type: 'text', text: 'The wheelbarrow is by the gate.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start({
    ...model,
    env: {
      ...model.env,
      NIXIE_REQUEST_COPIES: 'always',
      NIXIE_REQUEST_COPIES_DIR: ctx.copiesFolder,
    },
  });

  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.openSummary('Options');
  await page.view.click('input[aria-label="Model input"]');
  await page.waitForText('Choose a reply or a turn.');
  await page.send('Where is the wheelbarrow?');
  await page.waitForText('The wheelbarrow is by the gate.');
  await page.waitForSelector('pre[aria-label="Full model request"]');

  const body: unknown = await page.view.evaluate(
    'document.querySelector(\'pre[aria-label="Full model request"]\').textContent',
  );

  const [received] = model.requests;

  invariant(received !== undefined, 'the scripted provider received the request');

  expect(body).toBe(received);

  await page.view.click('button[aria-label="Close model input"]');

  const closed = await page.view.evaluate(
    'document.querySelector(\'aside[aria-label="What the model was sent"]\') === null',
  );

  expect(closed).toBe(true);
});

test('it opens the work window without moving the conversation or its model input', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();
  await page.openSummary('Options');
  await page.view.click('input[aria-label="Model input"]');
  await page.waitForText('Choose a reply or a turn.');

  const readLayout = (): Promise<unknown> =>
    page.view
      .evaluate(`['textarea', 'aside[aria-label="What the model was sent"]'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    })`);

  const before = await readLayout();

  const open = '[aria-label="What nixie is doing"]:popover-open';

  await page.view.click('button[aria-label="Show what nixie is doing"]');
  await page.waitForSelector(open);

  const during = await readLayout();

  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');
  await page.view.click('button[aria-label="Show what nixie is doing"]');
  await page.waitForSelector(open);
  await page.view.click('textarea');
  await page.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');
  await page.view.click('button[aria-label="Show what nixie is doing"]');
  await page.view.click('button[aria-label="Close what nixie is doing"]');
  await page.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');

  expect([during, await readLayout()]).toStrictEqual([before, before]);
});

test('it keeps the thread beside the reply details at 1280x860, without moving the conversation', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [{ type: 'text', text: 'The rake hangs in the shed.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('Where is the rake?');
  await page.waitForText('The rake hangs in the shed.');

  const reply = '[aria-label="Conversation"] button[aria-haspopup="dialog"][aria-label^="How "]';

  const readThread = (): Promise<unknown> =>
    page.view.evaluate(`(() => {
      const { left, right } = document.querySelector('ol[aria-label="Conversation"]').getBoundingClientRect();
      return { left, right };
    })()`);

  await page.waitForSelector(reply);

  const before = await readThread();

  await page.view.click(reply);
  await page.waitForSelector('dialog[open] button[aria-label="Close reply details"]');

  const during = await readThread();

  const beside: unknown = await page.view.evaluate(`(() => {
    const panel = document.querySelector('dialog[open]').getBoundingClientRect();
    const thread = document.querySelector('ol[aria-label="Conversation"]').getBoundingClientRect();
    return panel.right <= thread.left || panel.left >= thread.right;
  })()`);

  await page.view.click('button[aria-label="Close reply details"]');
  await page.waitForSelector('body:not(:has(dialog[open]))');
  await page.waitForPaint();

  expect({ beside, during, after: await readThread() }).toStrictEqual({
    beside: true,
    during: before,
    after: before,
  });
});

test('it marks pasted text for the model and sends a BMP as a file', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [{ type: 'text', text: 'Saturday it is.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  const bitmap = await ctx.writeBitmap('seed-swap.bmp');

  // the browser itself cuts and pastes, so the page hears what a person's paste makes it hear
  await page.view.click('textarea');
  await page.view.type('Swap moved to Sat 9am');
  await page.pressEditKeys('selectAll');
  await page.pressEditKeys('cut');
  await page.view.type('  Check this: ');
  await page.pressEditKeys('paste');
  await page.updateFileField('input[type=file][multiple]', bitmap);
  await page.waitForText('seed-swap.bmp');

  await page.waitForSelector(
    'form:has(textarea[aria-label="Message"]) button[type=submit]:enabled',
  );

  await page.view.press('Enter');
  await page.waitForText('Saturday it is.');

  await page.waitForSelector(
    'li[id^="message-"] img[alt="seed-swap.bmp"],li[id^="message-"] button[aria-label^="Download seed-swap.bmp"]',
  );

  const button = 'button[aria-label="Message actions"]';

  const readLayout = () =>
    page.view.evaluate(`(() => {
    const first = document.querySelector('ol[aria-label="Conversation"] li[id^="message-"]');
    const file = first.querySelector('[aria-label="File seed-swap.bmp"]').getBoundingClientRect();
    const actions = first.querySelector('${button}').getBoundingClientRect();
    return { x: actions.left, y: actions.top, below: actions.top >= file.bottom };
  })()`);

  await page.waitForPaint();

  const before = await readLayout();

  await page.view.click(button);
  await page.waitForButton('Forget');
  await page.waitForSelector('button[aria-label^="How "][aria-label*=" answered"]');
  await page.waitForPaint();

  const layout = await readLayout();

  expect(layout).toMatchObject({ below: true });
  expect(layout).toStrictEqual(before);

  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Message actions"]:focus');

  const laptop = await served.enrol('Laptop');

  const client = served.client(laptop.token);

  const messages = await client.act('conversation.read', {});

  invariant(messages.kind === 'done', `the read ended ${messages.kind}`);

  const sent = messages.value.find(
    (message) => message.state === 'present' && message.files !== undefined,
  );

  invariant(sent?.state === 'present' && sent.files !== undefined, 'the message has a file');

  const opened = await client.openFile(sent.files[0] ?? '');

  const bytes = opened.kind === 'opened' ? await opened.file.bytes() : null;
  const read = ctx.readTexts(model.requests[0] ?? '{"messages":[]}').join('\n');

  expect({ bytes, read }).toStrictEqual({
    bytes: await Bun.file(bitmap).bytes(),
    read: expect.stringMatching(
      /\nCheck this: <pasted [^>]*>Swap moved to Sat 9am<\/pasted [^>]*>\n<dropped-file [^>]*name="seed-swap\.bmp"[^>]*bytes="70"/u,
    ),
  });
});

test.each([
  [1280, 860, false],
  [390, 844, true],
] as const)(
  'it opens a long conversation at the message that a link names, with nothing past the edge, at %ix%i',
  async (width, height, isMobile) => {
    const ctx = await setupTest();
    const served = await ctx.start(null);
    const laptop = await served.enrol('Laptop');

    const you = served.client(laptop.token);

    const first = await you.act('conversation.post', { text: `The first bed ${'x'.repeat(300)}` });

    await Promise.all(
      Array.from({ length: 100 }, (_, index) =>
        you.act('conversation.post', { text: `Bed ${index}` }),
      ),
    );

    await you.act('conversation.post', { text: 'The last bed' });

    invariant(first.kind === 'done', 'the first message was posted');

    const page = await openBrowserPage(served.url, served.issueCode);

    await page.view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      mobile: isMobile,
      deviceScaleFactor: 1,
    });

    await page.signIn();
    await page.waitForText('The last bed');
    await page.view.navigate(`${served.url}/?message=${first.value.messageID}`);
    await page.waitForText('The first bed');

    const layout: unknown = await page.view.evaluate(`(() => {
      const message = document.querySelector('#message-${first.value.messageID}');
      const scroller = document.querySelector('ol[aria-label="Conversation"]').parentElement;
      const box = message.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      let hasOuterScroll = document.documentElement.scrollHeight > innerHeight;
      for (let ancestor = scroller.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const overflow = getComputedStyle(ancestor).overflowY;
        if ((overflow === 'auto' || overflow === 'scroll') && ancestor.scrollHeight > ancestor.clientHeight) {
          hasOuterScroll = true;
        }
      }
      return {
        hasOuterScroll,
        isInView: box.top >= view.top && box.top < view.bottom,
        isScrollable: scroller.scrollHeight > scroller.clientHeight,
        isScrolledSideways: scroller.scrollWidth > scroller.clientWidth,
        doesPageOverflow: document.documentElement.scrollWidth > innerWidth,
      };
    })()`);

    expect(layout).toStrictEqual({
      hasOuterScroll: false,
      isInView: true,
      isScrollable: true,
      isScrolledSideways: false,
      doesPageOverflow: false,
    });

    await page.clickButton('Back to latest');

    const atEnd = await page.view.evaluate<boolean>(`(() => {
      const scroller = document.querySelector('ol[aria-label="Conversation"]').parentElement;
      return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 1;
    })()`);

    expect(atEnd).toBe(true);
  },
);

test('it keeps the message you read in place on a phone while older ones load above it', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'The first bed' });

  // A new turn would move the messages independently of the history load.
  await you.act('kernel.pause', {});

  await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      you.act('conversation.post', { text: `Bed ${index}` }),
    ),
  );

  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.holdReplies('beforeMessageID');
  await page.signIn();
  await page.waitForText('Resume nixie');
  await page.waitForSelector('ol[aria-label="Conversation"] li[id^=message-]:nth-of-type(3)');

  const before: unknown = await page.view.evaluate(`(() => {
    const list = document.querySelector('ol[aria-label="Conversation"]');
    const scroller = list.parentElement;
    scroller.scrollTop = 80;
    const bounds = scroller.getBoundingClientRect();
    const read = [...list.querySelectorAll('li[id^=message-]')].find((line) => {
      const box = line.getBoundingClientRect();
      return box.top >= bounds.top && box.bottom <= bounds.bottom;
    });
    const readTop = () => read.getBoundingClientRect().top;
    globalThis.readTop = readTop;
    return Math.round(readTop());
  })()`);

  await page.waitForText('Loading earlier messages…');
  await page.waitForPaint();
  await page.releaseReplies();
  await page.waitForText('The first bed');
  await page.waitForPaint();

  const after: unknown = await page.view.evaluate('Math.round(globalThis.readTop())');

  expect(after).toBe(before);
});

test('it keeps the Vault sections in reach on a phone and lands below the links on a laptop', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  const nav = 'nav[aria-label="Vault sections"]';
  const issues: string[] = [];

  await page.signIn();

  for (const width of [320, 1024]) {
    await page.view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height: 700,
      deviceScaleFactor: 1,
      mobile: width === 320,
    });

    await page.view.navigate(`${served.url}/vault`);
    await page.waitForSelector(nav);
    await page.waitForPaint();

    const clipped = await page.view
      .evaluate(`[...document.querySelectorAll('${nav} a')].filter(link => {
      const box = link.getBoundingClientRect();
      const ground = link.closest('nav').lastElementChild.getBoundingClientRect().top;
      const floats = link.querySelector('svg') && Math.abs(box.bottom - ground) > 1;
      return box.left < 0 || box.right > innerWidth || box.height < 44 || floats;
    }).map(link => link.textContent).join(', ')`);

    if (clipped !== '') {
      issues.push(`${String(width)}px, clipped, short or floating links: ${String(clipped)}`);
    }

    for (const id of ['vault-groups-heading', 'locked-secrets-heading', 'vault-entries-heading']) {
      const selector = `${nav} a[href="#${id}"]`;

      await page.view.evaluate(
        `document.querySelector('${selector}').scrollIntoView({block:'center'})`,
      );

      await page.waitForPaint();
      await page.view.click(selector);
      await page.waitForPaint();
      await page.waitForSelector(`#${id}:focus`);
      await page.waitForPaint();

      const exposed = await page.view.evaluate(`(() => {
        const heading = document.activeElement;
        const box = heading.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x+5,box.y+box.height/2);
        return heading.contains(hit) && location.hash === '#${id}';
      })()`);

      if (exposed !== true) {
        issues.push(`${String(width)}px, hidden heading or wrong location: ${id}`);
      }
    }
  }

  await page.view.navigate(served.url);
  await page.waitForSelector('textarea');
  await page.view.navigate(`${served.url}/vault#vault-groups-heading`);
  await page.waitForSelector('#vault-groups-heading:focus');

  expect(issues).toStrictEqual([]);
});

test('it opens both Vault add links and keeps the account draft when switching on a phone', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(`${served.url}/vault`);
  await page.waitForButton('Add an item');
  await page.clickButton('Add an item');
  await page.waitForSelector('dialog[open] form[aria-label="Add an entry"]');

  const label = 'dialog form[aria-label="Add an entry"] input[name=label]';

  await page.writeField(label, 'Window boxes');
  await page.clickButton('Card');
  await page.waitForSelector('dialog div:not([hidden]) > form[aria-label="Add a card"]');
  await page.clickButton('Account');

  const kept = await page.view.evaluate(`document.querySelector('${label}').value`);

  expect(kept).toBe('Window boxes');

  await page.view.press('Escape');
  await page.waitForSelector('main header button:focus');
  await page.waitForSelector('main a[href="/passkeys"]');
  await page.view.navigate(served.url);
  await page.waitForSelector('textarea');
  await page.view.navigate(`${served.url}/vault#vault-add-card-heading`);
  await page.waitForSelector('dialog[open] div:not([hidden]) > form[aria-label="Add a card"]');
  await page.clickButton('Close');
  await page.view.navigate(served.url);
  await page.waitForSelector('textarea');
  await page.view.navigate(`${served.url}/vault#vault-add-heading`);
  await page.waitForSelector('dialog[open] div:not([hidden]) > form[aria-label="Add an entry"]');
  await page.view.press('Escape');
  await page.waitForSelector('body:not(:has(dialog[open]))');
});

test('it shows the password of a locked account after one tap of the passkey that locked it', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();
  await page.view.navigate(`${served.url}/vault`);

  const form = 'form[aria-label="Add an entry"]';

  await page.waitForButton('Add an item');
  await page.clickButton('Add an item');
  await page.waitForSelector(form);
  await page.writeField(`${form} input[name=label]`, 'Tide shop');
  await page.writeField(`${form} input[name=site]`, 'https://tide.example');
  await page.writeField(`${form} input[name=password]`, 'marlow-harbour-47');
  await page.clickButton('Add entry');
  await page.waitForText('The entry is added.');
  await page.clickButton('Close');
  await page.clickButton('Lock');
  await page.waitForButton('Unlock');
  await page.countSheets();
  await page.clickButton('Reveal password');
  await page.waitForText('marlow-harbour-47');

  const taps = await page.readSheetCount();

  expect(taps).toBe(1);
});

test('it tells you that other records stay before you forget a message', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('The spare key is under the blue pot.');
  await page.waitForText('Noted.');
  await page.view.click('button[aria-label="Message actions"]');
  await page.clickButton('Forget');

  const asked = await page.waitForText('Forget for good');

  expect(asked).toInclude('Nixie erases the text. Other records and past conversations stay.');
});

test('it keeps a narrow notebook search focused and opens a long title without side scrolling', async () => {
  const ctx = await setupTest();

  await ctx.writeNote({
    title: `Trail map ${'Cedar'.repeat(22)}`,
    body: 'Start by the bridge.',
    tags: ['orchard'],
  });

  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.view.navigate(`${served.url}/notebook`);

  const search = 'main input[type=search]';

  await page.waitForSelector(search);
  await page.writeField(search, 'trail');

  await waitFor(async () => {
    const words = await page.view.evaluate('new URL(location.href).searchParams.get("query")');

    expect(words).toBe('trail');
  });

  await page.waitForSelector('ul[aria-label="Notes"] a');

  const list: unknown = await page.view.evaluate(`({
    focused: document.activeElement === document.querySelector('main input[type=search]'),
    fits: document.documentElement.scrollWidth <= innerWidth,
  })`);

  const tag = 'input[aria-label="Tags"]';

  await page.writeField(tag, 'orch');
  await page.waitForSelector('[role="listbox"] [role="option"]');
  await page.view.press('ArrowDown');
  await page.view.press('Enter');
  await page.waitForSelector('button[aria-label="Remove orchard"]');

  const result = 'ul[aria-label="Notes"] a[href*="tags=orchard"]';

  await page.waitForSelector(result);
  await page.view.scrollTo(result);
  await page.view.click(result);
  await page.waitForText('Start by the bridge.');
  await page.clickButton('History');
  await page.waitForSelector('dialog[aria-label="History"] li a');
  await page.view.press('Escape');
  await page.waitForSelector('body:not(:has(dialog[open]))');
  await page.waitForPaint();

  const fits = await page.view.evaluate('document.documentElement.scrollWidth <= innerWidth');

  expect({ list, fits }).toStrictEqual({ list: { focused: true, fits: true }, fits: true });

  await page.waitForSelector('main a[href*="/notebook?"]');
  await page.view.scrollTo('main a[href*="/notebook?"]');
  await page.view.click('main a[href*="/notebook?"]');
  await page.waitForSelector('button[aria-label="Remove orchard"]');
  await page.waitForSelector('ul[aria-label="Notes"] a');

  const restored = await page.view.evaluate(`document.querySelector('${search}').value`);

  expect(restored).toBe('trail');
});

test('it keeps note actions in place as history loads and confirms forgetting in a dialog', async () => {
  const ctx = await setupTest();

  await ctx.writeNote({ title: 'Spare key', body: 'It is under the blue pot.' });

  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.holdReplies('notebook.versions');
  await page.watchButton('Note actions');
  await page.view.click('header nav a[href="/files"]');
  await page.view.click('aside nav a[href="/notebook"]');
  await page.view.click('ul[aria-label="Notes"] a');
  await page.waitForSelector('button[aria-label="Note actions"]:enabled');
  await page.waitForPaint();
  await page.releaseReplies();
  await page.waitForSelector('section[aria-label="History"] li');

  const tops = await page.readButtonTops();

  expect(tops).toStrictEqual([expect.any(Number)]);

  await page.view.click('button[aria-label="Note actions"]');
  await page.waitForSelector('button[role="menuitem"]');
  await page.view.click('button[role="menuitem"]');
  await page.waitForSelector('dialog[aria-label="Forget this note?"]');
  await page.clickButton('Keep');
  await page.waitForSelector('button[aria-label="Note actions"]:focus');
  await page.waitForText('It is under the blue pot.');
});

test('it keeps the buttons of a page in place when the banner above them loads', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.holdReplies('kernel.status');
  await page.watchButton('Search');
  await page.view.navigate(`${served.url}/memory`);
  await page.waitForSelector('button[aria-label="Session controls"]');
  await page.waitForPaint();
  await page.releaseReplies();
  await page.waitForSelector('form[role="search"] button');

  const tops = await page.readButtonTops();

  expect(tops).toStrictEqual([expect.any(Number)]);
});

test('it brings why an approval was refused into view, on a card taller than a phone', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'notebook_write',
          input: { title: 'Tomatoes', body: 'Water at dusk, and never at noon. '.repeat(80) },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'One note waits.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('rules.change', {
    kind: 'write',
    body: { name: 'ask me', ruling: 'ask', effects: ['notebook.write'] },
  });

  await laptop.act('conversation.post', { text: 'Note when to water the tomatoes.' });

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();
  await page.view.navigate(`${served.url}/approvals`);
  await page.openCards();
  await page.waitForSelector('button[name=approve]:enabled');

  await page.replaceReplies('kernel.answer', {
    kind: 'stale',
    current: { sentence: 'Write a note', fields: [] },
  });

  await page.view.evaluate(
    "document.querySelector('button[name=approve]').scrollIntoView({ block: 'center' })",
  );

  await page.view.click('button[name=approve]');
  await page.waitForText('This changed after you opened it.');
  await page.waitForPaint();

  const shown: unknown = await page.view.evaluate(`(() => {
    const notice = document.querySelector('[aria-label="What changed"]').getBoundingClientRect();
    const card = document.querySelector('main section').getBoundingClientRect();
    const field = document.querySelector('main section dl dt');
    return {
      isValueBelowLabel: field.nextElementSibling.getBoundingClientRect().top >= field.getBoundingClientRect().bottom,
      fits: document.documentElement.scrollWidth <= innerWidth,
      isCardTallerThanScreen: card.height > innerHeight,
      isNoticeInView: notice.top >= 0 && notice.bottom <= innerHeight,
    };
  })()`);

  expect(shown).toStrictEqual({
    isValueBelowLabel: true,
    fits: true,
    isCardTallerThanScreen: true,
    isNoticeInView: true,
  });
});

test('it scrolls a show that is longer than a phone to its last line, below the bar', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();
  await page.view.navigate(`${served.url}/my-screen`);
  await page.waitForSelector('main[aria-label=Screen] [data-screen]');

  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  const listed = await laptop.act('screens.list', {});

  invariant(listed.kind === 'done', 'nixie lists the screens');

  const own = listed.value.find((screen) => screen.isOnline);

  invariant(own !== undefined, 'the screen of the page is online');

  await laptop.act('screens.show', {
    screenID: own.screenID,
    markdown: `${'Low tide at six.\n\n'.repeat(60)}The last line`,
  });

  await page.waitForText('The last line');

  const shown: unknown = await page.view.evaluate(`(() => {
    const show = document.querySelector('[data-screen=blocks]');
    const last = [...show.querySelectorAll('p')].at(-1);
    const isBelowAtFirst = last.getBoundingClientRect().bottom > innerHeight;
    show.scrollTop = show.scrollHeight;
    const main = document.querySelector('main').getBoundingClientRect();
    const tabs = document.querySelector('header nav[aria-label=Main]').getBoundingClientRect();
    return {
      isBelowAtFirst,
      isLastInView: last.getBoundingClientRect().bottom <= tabs.top,
      endsAtTabs: Math.round(main.bottom) === Math.round(tabs.top),
      tabsAtBottom: Math.round(tabs.bottom) === innerHeight,
      isBelowBar: main.top > 0,
    };
  })()`);

  expect(shown).toStrictEqual({
    isBelowAtFirst: true,
    isLastInView: true,
    endsAtTabs: true,
    tabsAtBottom: true,
    isBelowBar: true,
  });
});

test('it opens the current display from Screens and reveals its controls from a keyboard on a phone', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(`${served.url}/screens`);
  await page.waitForText('Your displays');

  const expand = await page.view.evaluate(
    'document.querySelectorAll(\'main a[href="/screen"]\').length',
  );

  expect(expand).toBe(0);

  await page.view.click('main a[href="/widgets"]');
  await page.waitForText('Ask nixie to make a widget for one of your screens.');
  await page.view.click('main a[href="/screens"]');
  await page.waitForText('Your displays');
  await page.view.click('main a[href="/my-screen"]');
  await page.waitForText('Nothing on this screen yet');
  await page.waitForText('Full window');
  await page.view.click('main a[href="/screen"]');
  await page.waitForSelector('main[aria-label=Screen]');
  await page.view.press('Tab');
  await page.waitForSelector('button:focus');
  await page.waitForPaint();

  const controls = await page.view.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')].filter(button => button.checkVisibility({ visibilityProperty: true }));
    return {
      focused: document.activeElement.textContent,
      fits: buttons.every(button => {
        const box = button.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
      }),
    };
  })()`);

  expect(controls).toStrictEqual({ focused: 'Close', fits: true });

  await page.view.press('Enter');
  await page.waitForSelector('main a[href="/screen"]');
  await page.waitForText('Nothing on this screen yet');
});

test('it leaves full screen for the current display when you close the screen', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/screen`);
  await page.waitForSelector('main[aria-label=Screen]');

  // shows the buttons of the screen
  await page.view.click('main[aria-label=Screen]');
  await page.clickButton('Full screen');
  await page.waitForButton('Leave full screen');
  await page.clickButton('Close');
  await page.waitForSelector('main a[href="/screen"]');

  const left: unknown = await page.view.evaluate(
    '[location.pathname, document.fullscreenElement === null]',
  );

  expect(left).toStrictEqual(['/my-screen', true]);
});

test('it opens the Google client fields directly from the setup instructions on a phone', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.view.navigate(`${served.url}/google`);
  await page.waitForText('Set up your Google client');
  await page.clickButton('I have a client');
  await page.waitForSelector('main form input:focus');
  await page.waitForPaint();

  const setup = await page.view.evaluate(`(() => {
    const steps = document.querySelector('main ol[aria-label="Setup steps"]');
    const id = document.activeElement;
    const box = id.getBoundingClientRect();
    return {
      steps: steps.children.length,
      focused: id.labels[0].textContent.trim(),
      visible: document.elementFromPoint(box.x+box.width/2,box.y+box.height/2) === id,
      fits: steps.scrollWidth <= steps.clientWidth && steps.getBoundingClientRect().right <= innerWidth,
    };
  })()`);

  await page.view.press('Tab');
  await page.waitForSelector('main input[type=password]:focus');

  expect(setup).toStrictEqual({ steps: 6, focused: 'Client ID', visible: true, fits: true });
});

test('it finds a setting by group after scrolling Tinker and gets home from a missing page', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  const search = 'main input[type=search]';

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.signIn();
  await page.view.navigate(`${served.url}/tinker`);
  await page.waitForSelector(search);
  await page.view.evaluate("[...document.querySelectorAll('main a')].at(-1).scrollIntoView()");
  await page.waitForPaint();

  const stayed = await page.view.evaluate(`(() => {
    const field = document.querySelector('${search}');
    const box = field.getBoundingClientRect();
    return document.elementFromPoint(box.x + 16, box.y + box.height / 2) === field;
  })()`);

  expect(stayed).toBe(true);

  await page.writeField(search, 'access vau');
  await page.waitForText('1 match');
  await page.waitForPaint();

  const result = await page.view.evaluate(`[...document.querySelectorAll('main a')].map(link => {
    const box = link.getBoundingClientRect();
    return { path: link.pathname, visible: link.contains(document.elementFromPoint(box.x + 10, box.y + box.height / 2)) };
  })`);

  expect(result).toStrictEqual([{ path: '/vault', visible: true }]);

  await page.clickButton('Clear the search');
  await page.waitForSelector('main input[type=search]:focus');
  await page.waitForSelector('main a[href="/passkeys"]');
  await page.view.navigate(`${served.url}/lost-garden`);
  await page.waitForText('Page not found');
  await page.view.click('main a[href="/"]');
  await page.waitForSelector('textarea');
});

test('it keeps all six areas within reach on a phone and finds a setting without scrolling sideways', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();

  const tabs = 'header nav[aria-label=Main]';

  await page.waitForSelector(`${tabs} a[href="/tinker"]`);

  const visible: unknown = await page.view
    .evaluate(`[...document.querySelectorAll('header nav[aria-label=Main] a')]
    .filter(link => link.getBoundingClientRect().right <= innerWidth && link.offsetHeight > 0)
    .map(link => link.textContent)`);

  await page.view.click(`${tabs} a[href="/files"]`);
  await page.waitForSelector('nav[aria-label="Stuff"] a[href="/computer"]');

  const stuffFits = await page.view
    .evaluate<boolean>(`[...document.querySelectorAll('nav[aria-label="Stuff"] a')]
    .filter(link => link.checkVisibility())
    .some(link => link.pathname === '/computer' && link.getBoundingClientRect().right <= innerWidth)`);

  expect(stuffFits).toBe(true);

  await page.view.click(`${tabs} a[href="/tinker"]`);

  const search = 'input[aria-label="Find a setting or service"]';

  await page.waitForSelector(search);
  await page.view.click(search);
  await page.view.cdp('Input.insertText', { text: 'passkey' });
  await page.waitForSelector('main a[href="/passkeys"]');
  await page.waitForPaint();

  const matches: unknown = await page.view.evaluate(
    `[...document.querySelectorAll('main a')].map(link => link.pathname)`,
  );

  await page.writeField(search, 'images');
  await page.waitForSelector('main a[href="/drawing-settings"]');
  await page.view.click('main a[href="/drawing-settings"]');
  await page.waitForSelector('main a[href="/images"]');
  await page.view.click('main a[href="/images"]');
  await page.waitForSelector('main a[href="/drawing-settings"]');

  const setupForms = await page.view.evaluate<number>(
    'document.querySelectorAll("main input[type=password]").length',
  );

  expect(setupForms).toBe(0);

  expect({ visible, matches }).toStrictEqual({
    visible: ['Yap', 'Gossip', 'Brain', 'Stuff', 'Friends', 'Tinker'],
    matches: ['/passkeys'],
  });
});

test('it finds and pins an older thread on a phone and can reopen it after a reload', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('kernel.pause', {});

  const first = await you.act('conversation.create-thread', { message: 'Plan the orchard' });

  invariant(first.kind === 'done', 'could not open the first thread');

  // More than one page separates the oldest thread from the recent ones.
  await Promise.all(
    Array.from({ length: 32 }, (_, index) =>
      you.act('conversation.create-thread', { message: `Walk number ${index}` }),
    ),
  );

  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.signIn();
  await page.view.navigate(`${served.url}/threads`);
  await page.waitForText('Walk number 31');

  const oldest = 'main a[aria-label="Plan the orchard"]';

  const hidden = await page.view.evaluate<boolean>(`document.querySelector('${oldest}') === null`);

  expect(hidden).toBe(true);

  const subjectField = 'main input[aria-label="Thread subject"]';

  const readSearch = () =>
    page.view.evaluate(`(async () => {
    await document.fonts.ready;
    const input = document.querySelector('${subjectField}');
    const box = input.closest('form').getBoundingClientRect();
    return {
      width: box.width,
      top: box.top,
      listTop: document.querySelector('main ul[aria-label="Threads"]').getBoundingClientRect().top,
    };
  })()`);

  const before = await readSearch();

  await page.writeField(subjectField, 'orchard');
  await page.waitForSelector(oldest);
  await page.waitForPaint();

  const after = await readSearch();

  expect(after).toStrictEqual(before);

  await page.view.click('main button[aria-label="Pin Plan the orchard"]');
  await page.waitForSelector('main button[aria-label="Unpin Plan the orchard"]');
  await page.view.navigate(`${served.url}/threads`);
  await page.clickButton('Pinned');
  await page.waitForSelector('main ul[aria-label="Pinned threads"] a');
  await page.view.click(oldest);
  await page.waitForText('Plan the orchard');

  const path = await page.view.evaluate<string>('location.pathname');

  expect(path).toBe(`/threads/${first.value.threadID}`);
});

test('it returns focus to Images when you dismiss a missing picture opened by its address', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.view.navigate(`${served.url}/images?all=true&image=missing`);
  await page.waitForSelector('dialog[open] button[aria-label="Close"]:focus');

  const error = await page.waitForText('The image did not load.');

  expect(error).not.toInclude('Retry image');

  await page.view.press('Escape');
  await page.waitForSelector('main h1:focus');

  const result: unknown = await page.view.evaluate(`({
    fits: document.documentElement.scrollWidth <= innerWidth,
    all: new URL(location.href).searchParams.get('all'),
    image: new URL(location.href).searchParams.get('image'),
  })`);

  expect(result).toStrictEqual({ fits: true, all: 'true', image: null });
});

test('it opens the thread list over a phone, and gives the focus back on Escape, a tap beside it or a link', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });

  // The menu slides in, and a click on what is still off the screen never lands.
  await page.view.cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });

  await page.signIn();

  const readMenu = (): Promise<unknown> =>
    page.view.evaluate(`(() => {
      const menu = document.querySelector('dialog[aria-label="Browse threads"]');
      return {
        isOpen: menu?.open === true,
        holdsFocus: menu?.contains(document.activeElement) === true,
        isButtonFocused: document.activeElement.matches('button[aria-label="Browse threads"]'),
      };
    })()`);

  await page.view.click('button[aria-label="Browse threads"]');
  await page.waitForSelector('dialog[open] input[aria-label="Find a thread"]');
  await page.view.click('dialog[open] input[aria-label="Find a thread"]');

  const opened = await readMenu();

  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Browse threads"][aria-expanded="false"]');

  const escaped = await readMenu();

  await page.view.click('button[aria-label="Browse threads"]');
  await page.waitForSelector('button[aria-label="Browse threads"][aria-expanded="true"]');
  await page.view.click(370, 400);
  await page.waitForSelector('button[aria-label="Browse threads"][aria-expanded="false"]');

  const tapped = await readMenu();

  await page.view.click('button[aria-label="Browse threads"]');
  await page.waitForSelector('dialog[open] a[href="/threads"]');
  await page.view.click('dialog[aria-label="Browse threads"] a[href="/threads"]');
  await page.waitForSelector('button[aria-label="Browse threads"][aria-expanded="false"]');

  const followed = await readMenu();
  const path: unknown = await page.view.evaluate('location.pathname');

  const closed = { isOpen: false, holdsFocus: false, isButtonFocused: true };

  expect({ opened, escaped, tapped, followed, path }).toStrictEqual({
    opened: { isOpen: true, holdsFocus: true, isButtonFocused: false },
    escaped: closed,
    tapped: closed,
    followed: closed,
    path: '/threads',
  });
});

test('it leaves session controls free beside a card that pops up on a phone', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'notebook_write',
          input: { title: 'Tomatoes', body: 'Water at dusk.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'One note waits.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('rules.change', {
    kind: 'write',
    body: { name: 'ask me', ruling: 'ask', effects: ['notebook.write'] },
  });

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();
  await laptop.act('conversation.post', { text: 'Note when to water the tomatoes.' });
  await page.waitForSelector('aside[aria-label="Approval"] details summary');
  await page.waitForPaint();

  const top: unknown = await page.view.evaluate(`(() => {
    const menu = document.querySelector('button[aria-label="Session controls"]').getBoundingClientRect();
    const hit = document.elementFromPoint(menu.x + menu.width / 2, menu.y + menu.height / 2);
    return hit.closest('button, aside')?.getAttribute('aria-label');
  })()`);

  expect(top).toBe('Session controls');
});

test('it keeps the place of a card that pops up, with room to grow, as you open what it remembers', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'notebook_write',
          input: { title: 'Tomatoes', body: 'Water at dusk.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'One note waits.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('rules.change', {
    kind: 'write',
    body: { name: 'ask me', ruling: 'ask', effects: ['notebook.write'] },
  });

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 1400,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.signIn();
  await laptop.act('conversation.post', { text: 'Note when to water the tomatoes.' });

  const summary = 'aside[aria-label="Approval"] details summary';

  await page.waitForSelector(summary);
  await page.waitForPaint();

  const readTop = (): Promise<unknown> =>
    page.view.evaluate(
      `Math.round(document.querySelector(${JSON.stringify(summary)}).getBoundingClientRect().top)`,
    );

  const before = await readTop();

  await page.view.click(summary);
  await page.waitForSelector('aside[aria-label="Approval"] details[open]');
  await page.waitForPaint();

  const after = await readTop();

  expect({ before, after }).toStrictEqual({ before: expect.any(Number), after: before });
});

test('it draws the page in the theme of the system before the app has loaded', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }],
  });

  // the app never arrives, as on a slow network
  await page.view.cdp('Network.setBlockedURLs', { urls: ['*.js'] });
  await page.view.navigate(`${served.url}/`);

  const shown: unknown = await page.view.evaluate(`({
    theme: document.documentElement.dataset.theme,
    isEmpty: document.querySelector('#root').childElementCount === 0,
  })`);

  expect(shown).toStrictEqual({ theme: 'dark', isEmpty: true });
});

test('it runs a read that a rule asks about once you approve its card', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    buildSearchTurn(['triggers_set', 'triggers_list']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_set',
          name: 'triggers_set',
          input: {
            note: 'Water the ferns',
            when: { on: 'time.at', match: { at: '2026-12-17T12:00:00.000Z' } },
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'tool_use', id: 'toolu_list', name: 'triggers_list', input: {} }],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'The list waits.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'You water the ferns.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('rules.change', {
    kind: 'write',
    body: { name: 'ask me', ruling: 'ask', effects: ['threads.list-waits'] },
  });

  await laptop.act('conversation.post', {
    text: 'Set a trigger to water the ferns, then list it.',
  });

  await page.signIn();
  await page.view.navigate(`${served.url}/approvals`);
  await page.openCards();
  await page.waitForText('List the triggers');
  await page.waitForSelector('button[name=approve]:enabled');
  await page.view.click('button[name=approve]');
  await page.waitForText('Approved. nixie ran it.');

  const told = await waitFor(() => {
    const request = model.requests.at(4);

    invariant(request !== undefined, 'the model has not heard of the approval');

    return ctx.readTexts(request).join('');
  });

  expect(told).toInclude('Water the ferns');
});

test.each([390, 1280])(
  'it keeps the second question in place when the first is refused as stale and still waits at %ipx',
  async (width) => {
    const ctx = await setupTest();

    const model = await ctx.writeModel([
      () => ({
        blocks: ['Tomatoes', 'Beans'].map((title) => ({
          type: 'tool_use',
          id: `toolu_${title}`,
          name: 'notebook_write',
          input: { title, body: 'Water at dusk.' },
        })),
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'Two notes wait.' }], stopReason: 'end_turn' }),
    ]);

    const served = await ctx.start(model);
    const page = await openBrowserPage(served.url, served.issueCode);
    const enrolled = await served.enrol('Laptop');

    const laptop = served.client(enrolled.token);

    await laptop.act('rules.change', {
      kind: 'write',
      body: { name: 'ask me', ruling: 'ask', effects: ['notebook.write'] },
    });

    await laptop.act('conversation.post', { text: 'Note when to water each bed.' });

    await waitFor(async () => {
      const open = await laptop.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done' && open.value.length === 2, 'both questions do not wait yet');
    });

    await page.view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height: 860,
      mobile: false,
      deviceScaleFactor: 1,
    });

    await page.signIn();
    await page.view.navigate(`${served.url}/approvals`);
    await page.openCards();

    await waitFor(async () => {
      const readyCount: unknown = await page.view.evaluate(
        'document.querySelectorAll(\'section[aria-label^="Question "] button[name=approve]:enabled\').length',
      );

      invariant(readyCount === 2, 'the two cards do not take an answer yet');
    });

    await page.replaceReplies('kernel.answer', {
      kind: 'stale',
      current: { sentence: 'Write a note', fields: [] },
    });

    const readTop = (): Promise<unknown> =>
      page.view.evaluate(
        "document.querySelectorAll('section[aria-label^=\"Question \"]')[1].querySelector('button[name=approve]').getBoundingClientRect().top",
      );

    const before = await readTop();

    await page.view.evaluate(
      "document.querySelectorAll('section[aria-label^=\"Question \"]')[0].querySelector('button[name=approve]').click()",
    );

    await page.waitForText('This changed after you opened it.');
    await page.waitForPaint();

    const after = await readTop();

    expect(before).toBeNumber();
    expect(after).toBe(before);
  },
);

test('it forgets the selected file and keeps the message that delivered it', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeCodeModel([
    buildSearchTurn(['code_run', 'files_send']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: { language: 'bash', program: 'write out/plan.csv row,seeds' },
        },
      ],
      stopReason: 'tool_use',
    }),
    (body) => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_send',
          name: 'files_send',
          input: {
            fileID: /"file":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
            caption: 'The sowing plan',
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I sent you the plan.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('Make me a sowing plan file.');
  await page.waitForText('I sent you the plan.');
  await page.view.click('a[href="/files"]');

  const details = await page.waitForText('A code run wrote it');

  expect(details).not.toInclude('Forget run');

  await page.view.click('button[aria-label="Actions for plan.csv"]');
  await page.waitForSelector('button[role="menuitem"]:focus');
  await page.view.press('Enter');

  const asked = await page.waitForText('Other records and past conversations stay.');

  await page.waitForSelector('dialog[aria-label="Forget this file?"] button:enabled');
  await page.clickButton('Forget for good');

  const listed = await page.waitForText('No files yet.');

  await page.view.click('nav[aria-label="Main"] a[href="/"]');
  await page.waitForSelector('aside nav a[href="/threads"]');
  await page.view.click('aside nav a[href="/threads"]');
  await page.waitForSelector('main a[href="/"]');
  await page.view.click('main a[href="/"]');
  await page.waitForText('I sent you the plan.');

  const reply = '[aria-label="Conversation"] button[aria-haspopup="dialog"][aria-label^="How "]';

  await page.waitForSelector(reply);
  await page.view.click(reply);
  await page.waitForSelector('dialog[open] button[aria-label*=" tool call"]');
  await page.view.click('dialog[open] button[aria-label*=" tool call"]');
  await page.waitForText('Send you a file');

  const conversation = await page.view.evaluate<string>(
    'document.querySelector(\'ol[aria-label="Conversation"]\').innerText',
  );

  expect(asked).toInclude('Forget this file?');

  expect(asked).toInclude(
    'This erases “plan.csv” and its contents. Other records and past conversations stay.',
  );

  expect(listed).not.toInclude('plan.csv');

  // the file stands under the reply, though it came first
  expect(conversation.split('I sent you the plan.').at(-1)).toInclude('The sowing plan');
});

test('it forgets an action from the conversation and keeps the program’s files', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeCodeModel([
    buildSearchTurn(['code_run']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: { language: 'bash', program: 'write out/plan.csv row,seeds\nfill 40000' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'The plan is made.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await page.signIn();
  await page.send('Make me a sowing plan file.');
  await page.waitForText('The plan is made.');

  const activity = await you.act('kernel.activity', { newestFirst: true, limit: 50 });

  invariant(activity.kind === 'done', 'nixie lists what it did');

  const action = activity.value.records.find((record) => record.operation === 'code.run');

  invariant(action !== undefined, 'nixie recorded the code run');

  const result = await you.act('kernel.result', { actionID: action.id });

  invariant(result.kind === 'done' && result.value.result?.kind === 'done', 'the code run ended');

  const kept = z.object({ fileID: z.string() });
  const files = z.tuple([kept]);
  const ran = z.object({ stdout: kept, files }).parse(result.value.result.value);
  const reply = '[aria-label="Conversation"] button[aria-haspopup="dialog"][aria-label^="How "]';

  await page.waitForSelector(reply);

  const before = await page.view.evaluate(
    `document.querySelector('${reply}').getBoundingClientRect().toJSON()`,
  );

  await page.view.click(reply);
  await page.waitForSelector('dialog[open] button[aria-label*=" tool call"]');
  await page.view.click('dialog[open] button[aria-label*=" tool call"]');
  await page.waitForSelector('dialog[open] [aria-label="Tools"]');

  const layout: unknown = await page.view.evaluate(`(() => {
    const panel = document.querySelector('dialog[open]');
    const thread = document.querySelector('ol[aria-label="Conversation"]');
    const label = document.createRange();
    label.selectNodeContents(panel.querySelector('button[aria-label="Close reply details"]'));
    return {
      beside: panel.getBoundingClientRect().left >= thread.getBoundingClientRect().right ||
        panel.getBoundingClientRect().right <= thread.getBoundingClientRect().left,
      after: document.querySelector('${reply}').getBoundingClientRect().toJSON(),
      closeLines: label.getClientRects().length,
    };
  })()`);

  expect(layout).toStrictEqual({ beside: true, closeLines: 1, after: before });

  await page.clickButton('Run a bash program in a sandbox with no network → done');
  await page.waitForText('exitCode');
  await page.clickButton('Tool actions');
  await page.clickButton('Forget');
  await page.waitForSelector('dialog[aria-label="Forget this action?"] button:enabled');

  const asked = await page.view.evaluate<string>(
    `(() => {
      const dialog = document.querySelector('dialog[aria-label="Forget this action?"]');
      return document.getElementById(dialog.getAttribute('aria-describedby')).textContent;
    })()`,
  );

  await page.clickButton('Forget for good');

  const shown = await page.waitForText('This was forgotten.');
  const file = await you.act('files.open', { file: ran.files[0].fileID });
  const copy = await you.act('files.open', { file: ran.stdout.fileID });

  expect({
    asked,
    hasResult: shown.includes('exitCode'),
    file: file.kind,
    copy: copy.kind,
  }).toStrictEqual({
    asked:
      'Forget this action for good? nixie withdraws any pending questions and abandons pending sends for this action. Other records and past conversations stay. Restoring an older backup can bring it back. Delete older backups to prevent that.',
    hasResult: false,
    file: 'done',
    copy: 'done',
  });
});

test('it loads the older files as you scroll, marks the one it sent you, and downloads one from a blob', async () => {
  const ctx = await setupTest();

  const rows = Array.from({ length: 32 }, (_, index) => String(index + 1).padStart(2, '0'));

  const model = await ctx.writeCodeModel([
    buildSearchTurn(['code_run', 'files_send']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: {
            language: 'bash',
            program: rows.map((row) => `write out/row-${row}.csv seeds,${row}`).join('\n'),
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    (body) => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_send',
          name: 'files_send',
          input: {
            fileID: /"file":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I sent you the first row.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('Make me a file for each row.');
  await page.waitForText('I sent you the first row.');

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 1024,
    height: 618,
    mobile: false,
    deviceScaleFactor: 1,
  });

  await page.clickButton('Show what nixie is doing');

  // Holds back the save, so the test leaves no file on the disk, and keeps what it would save. The
  // page's policy lets no script fetch a blob URL, so it keeps the blob itself.
  await page.view.evaluate(`(() => {
    const createURL = URL.createObjectURL.bind(URL);
    const blobs = new Map();
    URL.createObjectURL = (blob) => {
      const url = createURL(blob);
      blobs.set(url, blob);
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      globalThis.saved = blobs.get(this.href).text().then((text) => [this.download, text]);
    };
  })()`);

  const download = '[aria-label="Recent files"] button[aria-label="Download row-03.csv"]';

  await page.waitForSelector(download);
  await page.view.evaluate(`document.querySelector('${download}').focus()`);
  await page.waitForPaint();

  const canSeeFile = await page.view.evaluate(`(() => {
    const button = document.querySelector('${download}');
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2));
  })()`);

  expect(canSeeFile).toBe(true);

  await page.view.press('Enter');

  await waitFor(
    async () => {
      const saved: unknown = await page.view.evaluate('globalThis.saved');

      expect(saved).toStrictEqual(['row-03.csv', 'seeds,03']);
    },
    { label: 'download from Recent files' },
  );

  await page.view.evaluate('globalThis.saved = undefined');
  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');
  await page.view.click('a[href="/files"]');

  const first = await page.waitForText('row-30.csv');

  await page.waitForSelector('main ul[aria-label="Files"]:not(:has(button:disabled))');
  await page.view.evaluate("document.querySelector('main').scrollIntoView({ block: 'end' })");
  await page.waitForText('row-32.csv');

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  const search = 'main input[type=search]';

  await page.waitForSelector(search);
  await page.writeField(search, 'row-32');
  await page.waitForSelector('li[aria-label="row-32.csv"]');
  await page.clickButton('Grid');
  await page.waitForSelector('[aria-label="File layout"] button:last-child[aria-pressed=true]');
  await page.waitForPaint();

  const filtered: unknown = await page.view.evaluate(`({
    shown: [...document.querySelectorAll('ul[aria-label="Files"] > li')]
      .filter((row) => row.checkVisibility()).map((row) => row.ariaLabel),
    fits: document.documentElement.scrollWidth <= innerWidth,
  })`);

  expect(filtered).toStrictEqual({ shown: ['row-32.csv'], fits: true });

  await page.clickButton('List');
  await page.waitForSelector('[aria-label="File layout"] button:first-child[aria-pressed=true]');

  await page.waitForSelector(
    'li[aria-label="row-32.csv"] button[aria-label="Download row-32.csv"]',
  );

  await page.view.click('main button[aria-label="Clear the search"]');
  await page.waitForText('row-01.csv');
  await page.view.scrollTo('button[aria-label="Download row-32.csv"]');
  await page.view.click('button[aria-label="Download row-32.csv"]');
  await page.waitForPaint();

  const saved: unknown = await waitFor(
    async () => {
      const read: unknown = await page.view.evaluate('globalThis.saved');

      expect(read).toBeArray();

      return read;
    },
    { label: 'the saved file' },
  );

  const sent: unknown = await page.view.evaluate(
    "[...document.querySelectorAll('li')].filter((tile) => tile.innerText.includes('Sent to you')).map((tile) => tile.ariaLabel)",
  );

  expect(first).not.toInclude('row-31.csv');

  expect({ saved, sent }).toStrictEqual({
    saved: ['row-32.csv', 'seeds,32'],
    sent: ['row-01.csv'],
  });
});

test('it says that a turn waits for its model, after a reload too, and tries at once when you press Retry', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => Promise.reject(new Error('the model is out of reach')),
    () => ({ blocks: [{ type: 'text', text: 'The beans need water.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('How do the beans look?');
  await page.waitForText('or when you send a message.');
  await page.view.navigate(served.url);

  const reloaded = await page.waitForText('or when you send a message.');

  await page.clickButton('Retry');

  const answered = await page.waitForText('The beans need water.');

  expect({
    isExplained: /nixie failed to answer: .+\. It tries again at/u.test(reloaded),
    isNoticeGone: !answered.includes('It tries again at'),
    messages: answered.match(/How do the beans look\?/gu)?.length,
  }).toStrictEqual({ isExplained: true, isNoticeGone: true, messages: 1 });
});

test('it shows on the open failures page what keeps failing, and that it recovered, with no reload', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeCodeModel([
    buildSearchTurn(['code_run']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: { language: 'bash', program: 'write out/plan.csv row,seeds' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'The plan is ready.' }], stopReason: 'end_turn' }),
  ]);

  ctx.runtime.refusesDestroys = true;

  // This run leaves a sandbox behind, which the clean-up of the next run can't destroy either.
  const first = await ctx.start(model);
  const phone = await first.enrol('Phone');

  await first.client(phone.token).act('conversation.post', { text: 'Make me a sowing plan.' });

  await waitFor(() => {
    expect(model.requests).toHaveLength(3);
  });

  await first.stop();

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/failures`);
  await page.waitForText('Nothing keeps failing');

  // The clean-up waits 10 seconds after a round that failed, and shows from its second.
  ctx.clock.advance(10_000);

  const failing = await page.waitForText('Retrying');

  await page.waitForSelector('main li time[datetime]');

  ctx.runtime.refusesDestroys = false;

  ctx.clock.advance(10_000);

  const recovered = await page.waitForText('Nothing keeps failing');

  expect({ failing, isGone: !recovered.includes('sandboxes.clean-up') }).toStrictEqual({
    failing: expect.stringMatching(
      /sandboxes\.clean-up\s+Retrying\s+Since .+ · 2 failures\s+the sandbox runtime would not destroy 1 sandboxes/u,
    ),
    isGone: true,
  });
});

test('it loads a seventh tab, and sends a message from the first, with seven tabs of one browser open', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The beans need water.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const first = await openBrowserPage(served.url, served.issueCode);

  await first.signIn();
  await first.hide();

  for (let tab = 2; tab <= 7; tab += 1) {
    const page = await openBrowserPage(served.url, served.issueCode);

    await page.view.navigate(`${served.url}/failures`);
    await page.waitForText('Nothing keeps failing');
    await page.hide();
  }

  await first.show();
  await first.send('How do the beans look?');

  const answered = await first.waitForText('The beans need water.');

  expect(answered).toInclude('How do the beans look?');
});

test('it shows each of ten pages that you open one right after another, and holds one stream', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);

  const counter = ctx.countStreams(served);

  const page = await openBrowserPage(counter.url, served.issueCode);

  await page.signIn();

  for (let load = 1; load <= 10; load += 1) {
    await page.view.navigate(`${counter.url}/failures?load=${String(load)}`);
    await page.waitForText('Nothing keeps failing');
  }

  await waitFor(() => {
    expect(counter.countOpen()).toBe(1);
  });
});

test('it lets you press an old approval or forget old words only after a tab you come back to has caught up', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'notebook_write',
          input: { title: 'Tomatoes', body: 'Water at dusk.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'One note waits.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'The note is there.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const chat = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('rules.change', {
    kind: 'write',
    body: { name: 'ask me', ruling: 'ask', effects: ['notebook.write'] },
  });

  const threadID = 'conversation';
  const text = 'The key is under the blue pot.';

  const history = await laptop.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the laptop can read the conversation');

  const sent = await laptop.act('conversation.send', {
    threadID,
    membershipVersion: history.value.thread.membershipVersion,
    message: text,
  });

  invariant(sent.kind === 'done', 'the laptop sent the message');

  await chat.signIn();

  const [approvals] = await Promise.all([
    ctx.openHTTP2Page(served, '/approvals'),
    chat.waitForText('One note waits.'),
    chat.waitForText(text),
    chat.waitForSelector(
      'ol[aria-label="Conversation"] li[id^="message-"] ~ li[id^="message-"] button:enabled',
    ),
  ]);

  await chat.waitForButton('Dismiss');
  await chat.clickButton('Dismiss');

  await chat.view.click(
    'li[id^="message-"] ~ li[id^="message-"] button[aria-label="Message actions"]',
  );

  await chat.waitForButton('Forget');

  // The HTTPS proxy shares the session cookie with chat but has its own local storage.
  await approvals.clickButton('Continue');
  await approvals.waitForSelector('main section button[aria-expanded=false]');
  await approvals.openCards();
  await approvals.waitForSelector('button[name=approve]:enabled');

  const label = await approvals.view.evaluate<string>(
    "document.querySelector('button[name=approve]').textContent",
  );

  await chat.hide();
  await chat.holdReplies('conversation.read-thread');
  await approvals.holdReplies('kernel.questions');
  await chat.watchPressable('Forget');

  const questions = await laptop.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the laptop can read the approvals');

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'no approval waits');

  await laptop.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await approvals.waitForHeldReply();
  await approvals.hide();
  await approvals.watchPressable(label);
  await approvals.show();
  await approvals.waitForSelector('button[name=approve]:disabled');

  const erased = await laptop.act('conversation.forget', { messageID: sent.value.messageID });

  invariant(erased.kind === 'done', 'the laptop forgot the message');

  await chat.show();
  await chat.waitForHeldReply();

  // the erase in the stream drops the words while the read stays held
  const dropped = await chat.waitForText('— forgotten');

  await chat.waitForSelector('ol[aria-label="Conversation"] li[id^="message-"] button:disabled');

  const early = {
    canForget: await chat.readPressable(),
    canApprove: await approvals.readPressable(),
  };

  await chat.releaseReplies();
  await approvals.releaseReplies();

  await approvals.waitForText(
    'It was already answered: approved. You answered it in the browser “Laptop”.',
  );

  await chat.waitForButton('Forget');

  const forgotten = await chat.waitForText('— forgotten');

  expect({
    hadWords: dropped.includes(text),
    canForget: early.canForget,
    canApprove: early.canApprove,
    hasWords: forgotten.includes(text),
    couldApprove: await approvals.readPressable(),
  }).toStrictEqual({
    hadWords: false,
    canForget: false,
    canApprove: false,
    hasWords: false,
    couldApprove: false,
  });
});

test('it never lets you press Interrupt for a turn that ended while the tab was hidden, and sends what you write while it catches up', async () => {
  const ctx = await setupTest();

  const answer = Promise.withResolvers<void>();

  const model = await ctx.writeModel([
    async () => {
      await answer.promise;

      return { blocks: [{ type: 'text', text: 'The beans need water.' }], stopReason: 'end_turn' };
    },
    () => ({ blocks: [{ type: 'text', text: 'So do the ferns.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('How do the beans look?');
  await page.waitForText('Interrupt');
  await page.hide();
  await page.watchPressable('Interrupt');
  await page.holdReplies('conversation.read-thread');

  answer.resolve();

  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await waitFor(async () => {
    const read = await laptop.act('conversation.read-thread', { threadID: 'conversation' });

    expect(JSON.stringify(read)).toInclude('The beans need water.');
  });

  await page.show();
  await page.waitForText('Catching up…');
  await page.send('And the ferns?');

  // The model hears the message while the page still waits for its own reads.
  await waitFor(() => {
    expect(model.requests).toHaveLength(2);
  });

  // Until the page hears that nixie took the message, it could show the message's copy beside it.
  await page.waitForText('And the ferns?\n\nSent');

  const couldInterrupt = await page.readPressable();

  await page.releaseReplies();

  // The live preview can show the newer reply before the held reads end. Only a message that a read
  // brought can be forgotten.
  const sentActions =
    'li[id^="message-"] ~ li[id^="message-"] ~ li[id^="message-"] button[aria-label="Message actions"]';

  await page.waitForSelector(sentActions);
  await page.view.click(sentActions);
  await page.waitForButton('Forget');

  const answered = await page.waitForText('So do the ferns.');

  expect({
    couldInterrupt,
    sent: answered.match(/And the ferns\?/gu)?.length,
    hasReply: answered.includes('The beans need water.'),
  }).toStrictEqual({
    couldInterrupt: false,
    sent: 1,
    hasReply: true,
  });
});

test('it sends what you write, and turns its buttons on, in a tab you come back to with only its live updates blocked', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The beans need water.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'So do the ferns.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('How do the beans look?');
  await page.waitForText('The beans need water.');
  await page.blockLiveUpdates();
  await page.hide();
  await page.show();
  await page.send('And the ferns?');

  const sent = await page.waitForText('Sent');

  await waitFor(() => {
    expect(model.requests).toHaveLength(2);
  });

  await page.waitForText('Live updates unavailable.');
  await page.view.click('button[aria-label="Message actions"]');
  await page.waitForButton('Forget');
  await page.waitForButton('Start fresh');

  const shown = await page.waitForText('And the ferns?');

  expect({
    isSent: sent.includes('And the ferns?'),
    saysOutOfReach: shown.includes('out of reach'),
    saysCatchingUp: shown.includes('Catching up…'),
  }).toStrictEqual({ isSent: true, saysOutOfReach: false, saysCatchingUp: false });
});

test('it sends what you write, and turns its buttons on, in a tab you come back to while the read of its status keeps failing', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The beans need water.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'So do the ferns.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.send('How do the beans look?');
  await page.waitForText('The beans need water.');
  await page.hide();
  await page.failRequests('kernel.status');
  await page.show();
  await page.waitForButton('Start fresh');
  await page.view.click('button[aria-label="Message actions"]');
  await page.waitForButton('Forget');
  await page.send('And the ferns?');

  const answered = await page.waitForText('So do the ferns.');

  expect(answered).toInclude('And the ferns?');
});

test('it lets no page of another site draw nixie in a frame', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);

  const asked: string[] = [];

  // Passes each request on to nixie, and notes the answer's status with its path. A page that is drawn asks for its script.
  const passOn = async (request: Request): Promise<Response> => {
    const pathname = new URL(request.url).pathname;

    const answered = await toSettledResult(fetch(new URL(pathname, served.url)));

    const answer =
      answered.status === 'fulfilled' ? answered.value : new Response(null, { status: 502 });

    asked.push(`${String(answer.status)} ${pathname}`);

    return answer;
  };

  const front = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: passOn });

  registerTestCleanup(() => front.stop(true));

  const nixieURL = `http://localhost:${String(front.port)}/`;

  const other = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        `<iframe src="${nixieURL}" onload="document.body.append('the frame ended its load')"></iframe>`,
        { headers: { 'content-type': 'text/html' } },
      ),
  });

  registerTestCleanup(() => other.stop(true));

  const page = await openBrowserPage(nixieURL, served.issueCode);

  await page.view.navigate(`http://localhost:${String(other.port)}/`);
  await page.waitForText('the frame ended its load');

  // Checked before the page opens on its own, because a script that was drawn once comes from the cache.
  expect(asked.splice(0)).toStrictEqual(['200 /']);

  await page.view.navigate(nixieURL);

  await waitFor(() => {
    expect(asked).toContainEqual(expect.stringMatching(/^200 \/assets\/.*\.js$/u));
  });
});

test('it shows the pages a second distribution lists, and none that the session cannot use', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model, undefined, 'test-utils/start-garden-web.tsx');
  const page = await openBrowserPage(served.url, served.issueCode);
  const code = await served.issueCode();

  await page.view.navigate(new URL('/garden', served.url).href);
  await page.waitForSelector('input[autocomplete=one-time-code]');
  await page.enrol(code);

  const garden = await page.waitForText('What grows now');

  await page.clickButton('Not now');
  await page.clickButton('Break this page');

  const failed = await page.waitForText('This page stopped working');

  await page.clickButton('Open it again');
  await page.waitForText('What grows now');

  expect(failed).toInclude('Go to the first page');

  await page.view.navigate(new URL('/shed', served.url).href);
  await page.waitForText('Every tool you own');
  await page.view.navigate(new URL('/weather', served.url).href);
  await page.waitForText('Rain this week');
  await page.view.navigate(new URL('/orchard', served.url).href);

  const orchard = await page.waitForText('This browser has no page at this address.');

  expect({
    bar: ['Threads', 'Garden', 'Shed', 'Weather', 'Orchard', 'Notebook'].filter((label) =>
      garden.includes(label),
    ),
    isOrchardShown: orchard.includes('Every tree'),
  }).toStrictEqual({ bar: ['Threads', 'Garden', 'Shed', 'Weather'], isOrchardShown: false });
});

test('it keeps the search key when you cancel replacement and removal by keyboard on a phone', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.view.navigate(`${served.url}/web-search`);

  const keyInput = 'main form input[type=password]';

  await page.waitForSelector(keyInput);
  await page.writeField(keyInput, 'dahlias-in-august');
  await page.clickButton('Save the key');
  await page.waitForText('Key fingerprint');
  await page.clickButton('Replace the key');
  await page.waitForSelector(`${keyInput}:focus`);
  await page.view.press('Escape');
  await page.waitForButton('Replace the key');
  await page.clickButton('Remove the key');
  await page.waitForButton('Keep');
  await page.view.press('Escape');
  await page.waitForButton('Remove the key');
  await page.view.reload();
  await page.waitForText('Key fingerprint');
  await page.clickButton('Remove the key');
  await page.clickButton('Remove it');
  await page.waitForSelector(keyInput);

  const after = await page.view.evaluate(`[
    document.querySelector('${keyInput}').value,
    document.querySelector('main form button[type=submit]').disabled,
    document.querySelector('main').scrollWidth <= innerWidth
  ]`);

  expect(after).toStrictEqual(['', true, true]);
});

test('it fits the phone number setup on a narrow screen and waits for all four fields', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await page.view.navigate(`${served.url}/texts`);

  const number = 'main input[type=tel]';

  await page.waitForSelector(number);
  await page.writeField(number, '+15550100007');
  await page.view.press('Tab');
  await page.waitForPaint();

  const form = await page.view.evaluate(`(() => {
    const fields = [...document.querySelectorAll('main form input')];
    return {
      fields: fields.map(field => field.type),
      next: document.activeElement === fields[1],
      fits: fields.every(field => field.getBoundingClientRect().right <= innerWidth),
      disabled: document.querySelector('main form button[type=submit]').disabled,
    };
  })()`);

  expect(form).toStrictEqual({
    fields: ['tel', 'text', 'text', 'password'],
    next: true,
    fits: true,
    disabled: true,
  });
});

test('it follows Chrome’s microphone permission for voice typing with no recording key', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/recordings`);
  await page.waitForText('nixie can’t listen to recordings yet.');
  await page.view.navigate(served.url);
  await page.openSummary('Attach or dictate');
  await page.waitForText('Turn on voice typing');

  const picker: unknown = await page.view.evaluate(
    `document.querySelector('input[accept^="audio/"]') !== null`,
  );

  await page.view.evaluate(`(() => {
    const stream = new AudioContext().createMediaStreamDestination().stream;
    globalThis.voiceTrack = stream.getAudioTracks()[0];
    navigator.mediaDevices.getUserMedia = async () => stream;
  })()`);

  await page.clickButton('Turn on voice typing');
  await page.waitForText('Voice typing on');

  const track: unknown = await page.view.evaluate('globalThis.voiceTrack.readyState');

  const permission = { origin: served.url, permission: { name: 'microphone' } };

  registerTestCleanup(async () => {
    await page.view.cdp('Browser.setPermission', { ...permission, setting: 'prompt' });

    const reset = await page.view.evaluate(
      "navigator.permissions.query({ name: 'microphone' }).then((it) => it.state)",
    );

    expect(reset).toBe('prompt');
  });

  await page.view.cdp('Browser.setPermission', { ...permission, setting: 'denied' });
  await page.waitForText('Voice typing blocked');
  await page.openSummary('Voice typing blocked');
  await page.waitForText('Allow the microphone for this site in your browser or web app settings.');
  await page.view.cdp('Browser.setPermission', { ...permission, setting: 'granted' });
  await page.waitForText('Voice typing on');
  await page.view.navigate(served.url);
  await page.openSummary('Attach or dictate');

  const after = await page.waitForText('Voice typing on');

  expect({ picker, track, blocked: after.includes('Voice typing blocked') }).toStrictEqual({
    picker: true,
    track: 'ended',
    blocked: false,
  });
});

test('it sends a recording picked again after removal and keeps it after disconnect', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Saved for later.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const robin = await ctx.writeSilence('robin.wav');

  const picker = 'input[accept^="audio/"]';

  const settings = await openBrowserPage(served.url, served.issueCode);

  await settings.signInWithPasskey();

  await Promise.all([
    settings.view.navigate(`${served.url}/recordings`),
    page.view.navigate(served.url),
  ]);

  await Promise.all([
    settings.waitForText('nixie can’t listen to recordings yet.'),
    page.waitForText('No messages yet.'),
  ]);

  await Promise.all([ctx.connectListener(settings), page.waitForSelector(picker)]);
  await settings.clickButton('Replace the key');
  await settings.waitForSelector('main form input[aria-label="This is the same account"]:focus');
  await settings.view.press('Escape');
  await settings.waitForButton('Replace the key');
  await settings.clickButton('Disconnect');
  await settings.waitForButton('Keep');
  await settings.view.press('Escape');
  await settings.waitForButton('Disconnect');
  await page.updateFileField(picker, robin);
  await page.waitForSelector('[aria-label="Take off robin.wav"]');

  await page.view.evaluate(
    `document.querySelector('${picker}').addEventListener('cancel', event => {
      event.target.setAttribute('data-cancelled', '');
    }, { once: true })`,
  );

  await page.view.cdp('Page.setInterceptFileChooserDialog', { enabled: true, cancel: true });
  await page.openSummary('Attach or dictate');
  await page.view.click(`label:has(${picker})`);
  await page.waitForSelector(`${picker}[data-cancelled]`);
  await page.openSummary('Attach or dictate');
  await page.view.click('[aria-label="Take off robin.wav"]');
  await page.waitForSelector('body:not(:has([aria-label="Attached files"]))');
  await page.updateFileField(picker, robin);
  await page.waitForSelector('[aria-label="Take off robin.wav"]');
  await page.send('Keep this sound.');
  await page.waitForText('Saved for later.');
  await settings.clickButton('Disconnect');
  await settings.clickButton('Disconnect it');
  await settings.waitForText('Potting shed disconnected.');
  await page.waitForSelector(picker);
  await page.view.reload();
  await page.waitForSelector('button[aria-label="Download robin.wav · 844 B"]');

  const laptop = await served.enrol('Laptop');

  const client = served.client(laptop.token);

  const messages = await client.act('conversation.read-thread', { threadID: 'conversation' });

  invariant(messages.kind === 'done', `the read ended ${messages.kind}`);

  const sent = messages.value.messages.find((message) => message.fileIDs !== undefined);

  invariant(sent?.fileIDs !== undefined, 'the message has a file');

  const opened = await client.openFile(sent.fileIDs[0] ?? '');

  const bytes = opened.kind === 'opened' ? await opened.file.bytes() : null;
  const read = ctx.readTexts(model.requests[0] ?? '{"messages":[]}').join('\n');

  expect({ bytes, read }).toStrictEqual({
    bytes: await Bun.file(robin).bytes(),
    read: expect.stringMatching(/<dropped-audio [^>]*name="robin\.wav" duration="0:01"/u),
  });
});

test.each([['robin.m4a'], ['robin.mp4']])(
  'it takes a recording picked as %s, whose type Chrome names in its own way',
  async (name) => {
    const ctx = await setupTest();

    const model = await ctx.writeModel([
      () => ({ blocks: [{ type: 'text', text: 'Heard it.' }], stopReason: 'end_turn' }),
    ]);

    const served = await ctx.start(model);
    const page = await openBrowserPage(served.url, served.issueCode);
    const robin = await ctx.writeSilence(name);

    const picker = 'input[accept^="audio/"]';

    await page.signInWithPasskey();
    await page.view.navigate(`${served.url}/recordings`);
    await page.waitForText('nixie can’t listen to recordings yet.');
    await ctx.connectListener(page);
    await page.view.navigate(served.url);
    await page.waitForSelector(picker);
    await page.updateFileField(picker, robin);
    await page.waitForSelector(`[aria-label="Take off ${name}"]`);
    await page.send('Listen to this.');
    await page.waitForText('Heard it.');

    const read = ctx.readTexts(model.requests[0] ?? '{"messages":[]}').join('\n');

    expect(read).toMatch(new RegExp(`<dropped-audio [^>]*name="${name}" duration="0:01"`, 'u'));
  },
);

test('it keeps a recording Chrome cannot play until you remove it and attach a playable one', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null, undefined, 'test-utils/start-garden-web.tsx');
  const page = await openBrowserPage(served.url, served.issueCode);
  const broken = await ctx.writeNoise('broken.wav');
  const robin = await ctx.writeSilence('robin.wav');

  const picker = 'input[accept^="audio/"]';

  await page.signIn();
  await page.updateFileField(picker, broken);
  await page.waitForSelector('[aria-label="Take off broken.wav"]');
  await page.updateFileField(picker, robin);
  await page.waitForText('A message takes 1 recording.');
  await page.view.click('[aria-label="Take off broken.wav"]');
  await page.waitForSelector('body:not(:has([aria-label="Attached files"]))');
  await page.updateFileField(picker, robin);
  await page.waitForSelector('[aria-label="Take off robin.wav"]');
});

test('it shows the recorded reply author, peer origin and wake limit on the original Conversation', async () => {
  const ctx = await setupTest();

  const provider = createJourneyResponder([
    () => ({
      blocks: [{ type: 'text', text: 'The west gate is open.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I read the survey.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const seeded = await startTestNixie({
    config: { ...ctx.store, homeZone: 'UTC' },
    deps: {
      clock: ctx.clock,
      ids: systemIDs,
      log: throwHookFailure,
      model: provider.buildDirect(),
    },
  });

  invariant(seeded.kind === 'started');

  const nixie = seeded.nixie;
  const you = nixie.you;
  const threadIDField = field.id('conversation.thread');
  const original = threadIDField.parse('conversation');

  const readThread = async (threadID: typeof original) => {
    const read = await you.act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done');

    return read.value;
  };

  let sourceID: string;

  try {
    const rules = await you.act('rules.change', {
      kind: 'write',
      body: {
        name: 'Allow the path survey',
        ruling: 'allow',
        effects: ['conversation.create', 'conversation.post-thread'],
      },
    });

    const agents = await you.act('agents.list', {});

    invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);

    const agentID = agents.value.defaultAgentID;

    const named = await you.act('agents.edit', { agentID, name: 'Cedar' });
    const limit = await you.act('conversation.set-wake-limit', { times: 1 });
    const posted = await you.act('conversation.post', { text: 'Which gate is open?' });

    invariant(rules.kind === 'done' && named.kind === 'done' && limit.kind === 'done');
    invariant(posted.kind === 'done');

    await waitFor(async () => {
      const history = await readThread(original);

      expect(history.messages.at(-1)?.text).toBe('The west gate is open.');
    });

    const renamed = await you.act('agents.edit', { agentID, name: 'Juniper' });

    const fromRoot = nixie.host.capability(getTestAgent(nixie), ['conversation.create'], {
      cause: [{ type: 'threads.thread', id: original }],
    });

    const opened = await fromRoot.act('conversation.create', { message: 'Tide path survey' });

    invariant(renamed.kind === 'done' && opened.kind === 'done', () => JSON.stringify(opened));

    sourceID = opened.value.threadID;

    const source = threadIDField.parse(sourceID);

    const inboxID = await waitFor(async () => {
      const history = await readThread(source);

      const [member] = history.thread.participants;

      invariant(member !== undefined);

      expect(history.messages.at(-1)?.text).toBe('I read the survey.');

      return member.inboxID;
    });

    const peer = nixie.host.capability(getTestAgent(nixie), ['conversation.post-thread'], {
      cause: [{ type: 'threads.thread', id: inboxID }],
    });

    const capped = await peer.act('conversation.post-thread', {
      threadID: original,
      message: 'The path by the pond is clear.',
    });

    invariant(capped.kind === 'done' && capped.value.wakeLimitReached, () =>
      JSON.stringify(capped),
    );
  } finally {
    await nixie.stop({ graceMs: 0 });
  }

  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.waitForText('The path by the pond is clear.');
  await page.waitForText('No agent woke for the post.');

  // The sidebar can already show the subject while the message still waits for its source.
  await page.waitForSelector(`main li a[href="/threads/${sourceID}"]`);

  const source = await page.view.evaluate(`(() => {
    const row = [...document.querySelectorAll('main li')].find((item) =>
      item.textContent.includes('The path by the pond is clear.'));
    const link = row?.querySelector('a');
    return { href: link?.getAttribute('href'), title: link?.textContent };
  })()`);

  const history = await page.waitForText('Cedar · claude-haiku-5-5');

  expect({ source, history }).toStrictEqual({
    source: { href: `/threads/${sourceID}`, title: 'Tide path survey' },
    history: expect.stringContaining('Which gate is open?'),
  });
});

test('it cancels a quiet timer from the original Conversation without stopping the thread', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    buildSearchTurn(['triggers_set']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_quiet',
          name: 'triggers_set',
          input: {
            when: {
              on: 'conversation.quiet',
              match: { from: '01:00', to: '05:00', quietMinutes: 30 },
            },
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I will look once you sleep.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  const readWaits = async () => {
    const read = await laptop.act('threads.list-waits', {});

    invariant(read.kind === 'done', 'nixie listed its waits');

    return read.value;
  };

  await page.signIn();
  await page.send('Look at the beds once I sleep.');
  await page.waitForText('I will look once you sleep.');

  const before = await readWaits();

  const quiet = before.find((wait) => wait.on === 'conversation.quiet');

  invariant(quiet !== undefined, 'the quiet wait is active');

  await page.openSummary('Options');
  await page.waitForSelector('button[aria-label^="Cancel timer,"]');
  await page.view.click('button[aria-label^="Cancel timer,"]');
  await page.waitForText('Timer cancelled.');
  await page.waitForButton('Pause thread');

  await waitFor(async () => {
    const after = await readWaits();

    expect(after).toStrictEqual([]);
  });

  expect(before.map((wait) => wait.on)).toStrictEqual(['conversation.quiet']);
});

test('it posts once a message whose answer was lost, after nixie restarted and the page reloaded', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The ferns thank you.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'You said that twice.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.loseReplies('conversation.send');
  await page.send('I watered the ferns.');
  await page.waitForButton('Discard');

  const restarted = await ctx.restart(served);

  await page.view.reload();
  await page.waitForText('The ferns thank you.');

  await waitFor(async () => {
    const kept: unknown = await page.view.evaluate(
      "Object.keys(localStorage).filter((key) => key.startsWith('nixie.unsent.message.')).length",
    );

    expect(kept).toBe(0);
  });

  const shown = await page.waitForText('I watered the ferns.');
  const laptop = await restarted.enrol('Laptop');

  const read = await restarted.client(laptop.token).act('conversation.read-thread', {
    threadID: 'conversation',
  });

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({
    messages: read.value.messages.length,
    requests: model.requests.length,
    timesShown: shown.split('I watered the ferns.').length - 1,
    offersDiscard: shown.includes('Discard'),
  }).toStrictEqual({ messages: 2, requests: 1, timesShown: 1, offersDiscard: false });
});

test('it drops the copy of a message whose answer was lost, once you had nixie forget the post', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.loseReplies('conversation.send');
  await page.send('The shears need oil.');
  await page.waitForText('No answer yet');

  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const actionID = await ctx.readPostID(you);

  const forgotten = await you.act('kernel.forget', {
    subject: { type: 'kernel.action', id: actionID },
  });

  invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);

  await page.view.reload();

  await waitFor(async () => {
    const stored = await page.view.evaluate(`({
      messages: Object.keys(localStorage).filter((key) => key.startsWith('nixie.unsent.message.')).length,
      posted: localStorage.getItem('nixie.unsent.posted'),
    })`);

    // a post that settles as sent also drops the copy, and leaves its answer under posted
    expect(stored).toStrictEqual({ messages: 0, posted: null });
  });
});

test('it says that a message may have been sent, and offers no second send, once the result of its post expired', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.loseReplies('conversation.send');
  await page.send('The shears need oil.');
  await page.waitForText('No answer yet');
  await ctx.advanceSignedIn(page, RESULTS_KEPT_MS);

  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const actionID = await ctx.readPostID(you);

  await waitFor(async () => {
    // the hourly round may have been at work as time moved on, and then sleeps for an hour more
    ctx.clock.advance(3_600_000);

    const read = await you.act('kernel.result', { actionID });

    expect(read).toMatchObject({ kind: 'done', value: { result: { kind: 'failed' } } });
  });

  await page.view.reload();

  await waitFor(async () => {
    const item = await page.view.evaluate(`(() => {
      const discard = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Discard');
      const shown = discard?.closest('li');
      return {
        status: shown?.querySelector('[role=status]').textContent.split(' · ')[0],
        buttons: [...(shown?.querySelectorAll('button') ?? [])].map((button) => button.textContent),
      };
    })()`);

    expect(item).toStrictEqual({ status: 'Maybe sent', buttons: ['Discard'] });
  });
});

test('it posts once a message you wrote while nixie was stopped, with two tabs open, after both reload', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The ferns thank you.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'You said that twice.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const other = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await other.signIn();
  await served.stop();
  await page.send('I watered the ferns.');
  await page.waitForButton('Discard');
  await page.clickButton('Session controls');
  await page.clickButton('Sign out');
  await page.waitForSelector('dialog[open][aria-label="Sign out"]');
  await page.waitForPaint();

  const choice = await page.view.evaluate('document.activeElement?.textContent');

  expect(choice).toBe('Stay signed in');

  await page.view.press('Escape');
  await page.waitForSelector('body:not(:has(dialog[open]))');
  await page.waitForButton('Discard');

  // the other tab hears of it through the browser's storage
  const heard = await other.waitForText('I watered the ferns.');
  const restarted = await ctx.restart(served);

  await Promise.all([page.view.reload(), other.view.reload()]);
  await page.waitForText('The ferns thank you.');
  await other.waitForText('The ferns thank you.');

  const laptop = await restarted.enrol('Laptop');

  const read = await restarted.client(laptop.token).act('conversation.read-thread', {
    threadID: 'conversation',
  });

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({
    offersDiscard: heard.includes('Discard'),
    messages: read.value.messages.length,
    requests: model.requests.length,
  }).toStrictEqual({ offersDiscard: true, messages: 2, requests: 1 });
});

test('it takes one passkey tap for the rules you widen in ten minutes, for the sign-in that tapped alone', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const device = await served.enrol('Potting shed');

  const shed = served.client(device.token);

  await shed.act('rules.change', {
    kind: 'write',
    body: { name: 'ferns', ruling: 'ask', effects: ['notebook.write'] },
  });

  const listed = await shed.act('rules.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  const rule = listed.value.find((candidate) => candidate.body?.name === 'ferns')?.rule ?? '';

  const laptop = await openBrowserPage(served.url, served.issueCode);
  const code = await served.issueCode();

  await laptop.view.navigate(`${served.url}/`);
  await laptop.addAuthenticator();
  await laptop.waitForSelector('input[autocomplete=one-time-code]');
  await laptop.enrol(code);
  await laptop.clickButton('Add a passkey');
  await laptop.waitForSelector('body:not(:has(dialog[open][aria-label="Add a passkey"]))');
  await laptop.clickButton('Continue');
  await laptop.view.navigate(`${served.url}/rules/${rule}`);
  await laptop.waitForSelector('main textarea');
  await laptop.countSheets();
  await laptop.updateOption('main select', 'allow');
  await laptop.clickButton('Save');
  await laptop.waitForText('Saved as version 2.');

  // the first box of the form names the actions, one a line
  await laptop.writeField('main textarea', 'notebook.write\nnotebook.retire');
  await laptop.clickButton('Save');
  await laptop.waitForText('Saved as version 3.');

  const sheets = await laptop.readSheetCount();

  // Signed in anew, it is another session, which no tap has been made in.
  await laptop.view.cdp('Network.clearBrowserCookies');
  await laptop.signIn();
  await laptop.view.navigate(`${served.url}/rules/${rule}`);
  await laptop.waitForSelector('main textarea');
  await laptop.countSheets();
  await laptop.writeField('main textarea', 'notebook.write\nnotebook.retire\nmemory.forget');
  await laptop.clickButton('Save');
  await laptop.waitForText('Saved as version 4.');

  expect({ sheets, sheetsAfterNewSignIn: await laptop.readSheetCount() }).toStrictEqual({
    sheets: 1,
    sheetsAfterNewSignIn: 1,
  });
});

test('it waits for a connection on a phone before it offers enrolment', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.cdp('Network.setBlockedURLs', { urls: ['*/rpc/*'] });

  await page.view.cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }],
  });

  await page.view.navigate(served.url);
  await page.waitForButton('Try now');

  const waiting = await page.waitForText('Waiting for nixie');
  const before = await page.view.evaluate('document.documentElement.dataset.theme');

  await page.view.cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }],
  });

  await page.waitForPaint();

  const theme = await page.view.evaluate('document.documentElement.dataset.theme');

  expect([before, theme]).toStrictEqual(['light', 'dark']);

  await page.view.cdp('Network.setBlockedURLs', { urls: [] });
  await page.clickButton('Try now');
  await page.waitForButton('Enrol');

  expect(waiting).not.toContain('Enrolment code');
});

test('it keeps enrolment within reach on a narrow phone', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(null);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(served.url);
  await page.waitForButton('Enrol');
  await page.waitForPaint();

  const fits = await page.view.evaluate(`(() => {
    const fields = [...document.querySelectorAll('main input, main button')];
    const confirm = document.querySelector('form button[type=submit]');
    return {
      clipped: fields.filter(field => {
        const box = field.getBoundingClientRect();
        return box.left < 0 || box.right > innerWidth;
      }).length,
      visible: confirm.getBoundingClientRect().bottom <= innerHeight,
    };
  })()`);

  expect(fits).toStrictEqual({ clipped: 0, visible: true });

  await page.clickButton('Enrol');
  await page.waitForSelector('input[autocomplete=one-time-code]:focus');

  const code = await served.issueCode();

  await page.enrol(code);
  await page.waitForSelector('dialog[open][aria-label="Add a passkey"]');
  await page.waitForPaint();

  const choice = await page.view.evaluate('document.activeElement?.textContent');

  expect(choice).toBe('Not now');

  await page.view.press('Escape');
  await page.waitForSelector('body:not(:has(dialog[open]))');
  await page.waitForButton('Continue');
});

test('it locks and opens every tab of the browser together, and shows nothing of a page while it is locked', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const first = await openBrowserPage(served.url, served.issueCode);
  const second = await openBrowserPage(served.url, served.issueCode);

  await first.signInWithPasskey();
  await second.view.navigate(`${served.url}/approvals`);
  await ctx.waitForRunningPage(second);
  await first.clickButton('Session controls');
  await first.clickButton('Lock now');

  const covers = [
    await first.waitForText('Open with your passkey'),
    await second.waitForText('Open with your passkey'),
  ];

  await second.view.reload();

  const reloaded = await second.waitForText('Open with your passkey');

  await first.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await first.waitForPaint();

  const fits = await first.view
    .evaluate(`[...document.querySelectorAll('main button')].every(button => {
    const box = button.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
  })`);

  expect(fits).toBe(true);

  await first.view.cdp('Emulation.clearDeviceMetricsOverride');
  await first.waitForPaint();
  await first.clickButton('Open with your passkey');

  const opened = [await ctx.waitForRunningPage(first), await ctx.waitForRunningPage(second)];

  expect({
    covered: [...covers, reloaded].filter((text) => text.includes('Yap')),
    stillLocked: opened.filter((text) => text.includes('This browser is locked')),
  }).toStrictEqual({ covered: [], stillLocked: [] });
});

test('it closes the live updates of an idle browser on time, and keeps it locked after a restart', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();
  await page.view.navigate(`${served.url}/this-browser`);
  await page.waitForSelector('input[type=number]');
  await page.writeField('input[type=number]', '1');
  await page.clickButton('Save');
  await page.waitForText('It locks once nobody has touched it for 1 minute.');

  // The page's own clock has a minute to go, so it can hear of the lock from nixie alone.
  ctx.clock.advance(60_000);

  const locked = await page.waitForText('Open with your passkey');

  await ctx.restart(served);
  await page.view.reload();

  const restarted = await page.waitForText('Open with your passkey');

  await page.clickButton('Open with your passkey');
  await page.waitForText('It locks once nobody has touched it for 1 minute.');

  expect(
    [locked, restarted].filter((text) => text.includes('Auto-lock this browser')),
  ).toStrictEqual([]);
});

test('it wakes covered from a sleep past its deadline, before nixie can be reached', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();
  await page.view.navigate(`${served.url}/this-browser`);
  await page.waitForSelector('input[type=number]');
  await page.writeField('input[type=number]', '5');
  await page.clickButton('Save');
  await page.waitForText('It locks once nobody has touched it for 5 minutes.');
  await page.setOffline(true);
  await page.advancePageClock(300_000);

  const woken = await page.waitForText('This browser is locked');

  expect(woken).not.toInclude('Auto-lock this browser');
});

test('it covers a browser that is offline at once, and tells nixie of the lock when it is back', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();
  await page.clickButton('Session controls');
  await page.waitForText('Lock now');
  await page.setOffline(true);
  await page.clickButton('Lock now');

  const offline = await page.waitForText('nixie has not heard of this lock yet.');

  await page.view.press('Tab');
  await page.waitForPaint();

  const inCover = await page.view.evaluate(
    "document.activeElement?.closest('main')?.querySelector('h1')?.textContent",
  );

  expect(inCover).toBe('This browser is locked');

  await page.setOffline(false);
  await page.waitForText('Open with your passkey');

  expect(offline).not.toInclude('Yap');
  expect(offline).not.toInclude('Pause nixie');
});

test('it adds a passkey with a code from the host on the Passkeys page, and lists it', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/passkeys`);
  await page.addAuthenticator();
  await page.waitForText('You have no passkey yet.');
  await page.clickButton('Add a passkey');

  const code = await served.issueCode();

  await page.writeField('form[aria-label="Add a passkey"] input[name=passkey-name]', 'Phone');
  await page.writeField('form[aria-label="Add a passkey"] input[name=enrolment-code]', code);
  await page.clickButton('Add with the code');
  await page.waitForSelector('li[aria-label="Phone"]');

  const shown = await page.waitForText('The passkey was added.');

  expect(shown).toInclude('with a code from the host');

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.waitForSelector('main a[href="/this-browser"]');
  await page.clickButton('Remove Phone');
  await page.waitForButton('Keep it');
  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Remove Phone"]:focus');

  const fits = await page.view
    .evaluate(`[...document.querySelectorAll('main input, main form, main li, main button')].every(node => {
    const box = node.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth;
  })`);

  expect(fits).toBe(true);

  await page.view.scrollTo('main a[href="/this-browser"]');
  await page.view.click('main a[href="/this-browser"]');
  await page.waitForText('Auto-lock this browser');
  await page.waitForSelector('[role=switch][aria-label="Notifications"]');
});

test('it says that a code from the host is wrong, and adds no passkey', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/passkeys`);
  await page.addAuthenticator();
  await page.waitForText('You have no passkey yet.');
  await page.clickButton('Add a passkey');

  await page.writeField(
    'form[aria-label="Add a passkey"] input[name=enrolment-code]',
    'WRONG-CODE1',
  );

  await page.clickButton('Add with the code');

  const shown = await page.waitForText('That code is unknown or lapsed.');

  expect(shown).toInclude('You have no passkey yet.');
});

test('it brings a browser to the enrolment form once another browser signs it out', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(`${served.url}/devices`);
  await page.waitForText('This browser');

  const device = await served.enrol('Potting shed');

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.reload();
  await page.waitForText('Potting shed');
  await page.clickButton('Sign out this browser');
  await page.waitForButton('Stay signed in');
  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Sign out this browser"]:focus');
  await page.clickButton('Sign out Potting shed');
  await page.waitForButton('Keep it signed in');
  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Sign out Potting shed"]:focus');

  const devices = await page.view.evaluate(`(() => {
    const list = document.querySelector('main ul[aria-label="Browsers"]');
    return {
      first: list.firstElementChild.textContent.includes('This browser'),
      fits: list.scrollWidth <= list.clientWidth && list.getBoundingClientRect().right <= innerWidth,
    };
  })()`);

  expect(devices).toStrictEqual({ first: true, fits: true });

  const shed = served.client(device.token);

  const listed = await shed.act('devices.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  const other = listed.value.find((session) => !session.isThisOne);

  const ended = await shed.act('devices.revoke', { sessionID: other?.sessionID ?? '' });

  await page.waitForSelector('input[autocomplete=one-time-code]');

  expect(ended).toMatchObject({ kind: 'done', value: { ended: [other?.deviceName] } });
});

test('it goes home when a bookmark opens the sign-in page with no return to finish', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();
  await page.view.navigate(new URL('/sign-in/finish', served.url).href);
  await page.waitForSelector('textarea[aria-label="Message"]');

  const address = await page.view.evaluate('location.pathname');

  expect(address).toBe('/');

  await page.view.navigate(new URL('/sign-in/return?error=access_denied', served.url).href);
  await page.waitForText('No sign-in waits for this page.');

  const cleared = await page.view.evaluate('location.pathname + location.search + location.hash');

  expect(cleared).toBe('/sign-in/finish');
});

test('it brings a return from an outside sign-in to the page that finishes it, and keeps no code in the address', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signIn();

  await page.view.navigate(
    new URL(
      '/sign-in/return?state=s1&code=code-foxglove&iss=https%3A%2F%2Faccounts.test',
      served.url,
    ).href,
  );

  // no sign-in waits, so nixie answers that it knows of none
  await page.waitForText('No sign-in waits for this page.');

  const address: unknown = await page.view.evaluate('location.href');

  expect(address).toBe(new URL('/sign-in/finish', served.url).href);
});

test('it goes on to the page that finishes an outside sign-in once a signed-out browser enrols', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.url, served.issueCode);
  const code = await served.issueCode();

  await page.view.navigate(
    new URL('/sign-in/return?state=s2&error=access_denied', served.url).href,
  );

  await page.waitForSelector('input[autocomplete=one-time-code]');
  await page.enrol(code);

  const shown = await page.waitForText('No sign-in waits for this page.');

  expect(shown).toInclude('Finish signing in');

  await page.clickButton('Not now');
  await page.view.click('main a[href="/"]');
  await page.waitForText('Device permissions');
  await page.clickButton('Continue');
  await page.waitForSelector('textarea');
});

test('it answers the message that waited once you connect the first model on the page and choose it', async () => {
  const ctx = await setupTest();
  const fresh = await ctx.startNew('Sow the peas in March.');
  const page = await openBrowserPage(fresh.url, fresh.issueCode);

  await page.signInWithPasskey();
  await page.waitForSelector('textarea');
  await page.send('When should I sow the peas?');
  await page.waitForText('When should I sow the peas?');
  await page.view.navigate(`${fresh.url}/models`);
  await page.waitForSelector('main a[href="/model-providers"]');
  await page.view.click('main a[href="/model-providers"]');
  await page.waitForSelector('li[aria-label="The shed"] button');
  await page.view.scrollTo('li[aria-label="The shed"] button');
  await page.view.click('li[aria-label="The shed"] button');

  const form = 'form[aria-label="Connect The shed"]';

  await page.waitForSelector(`${form} input[type=password]`);
  await page.writeField(`${form} input`, 'Greenhouse');
  await page.writeField(`${form} input[type=password]`, 'a-shed-key');
  await page.updateOption(`${form} select`, 'claude-sonnet-5-5');
  await page.clickButton('Save the key');
  await page.waitForText('Setup complete.');

  const waiting = await fresh.you.act('models.read', {});

  invariant(waiting.kind === 'done');

  expect(waiting.value.conversation.waiting).toBeString();
  expect(waiting.value.connections).toMatchObject([{ label: 'Greenhouse', permissions: [] }]);
  expect(fresh.requests).toHaveLength(0);

  await page.clickButton('Allow conversation');
  await page.waitForText('Stop conversation');

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(`${fresh.url}/models`);

  const models = 'form[aria-labelledby] select';

  await page.waitForSelector(models);
  await page.waitForPaint();

  const fits: unknown = await page.view.evaluate(`(() => {
    const choice = document.querySelector('${models}').getBoundingClientRect();
    return choice.left >= 0 && choice.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  })()`);

  expect(fits).toBe(true);

  const texts = await waitFor(async () => {
    const read = await fresh.readTexts();

    expect(read).toHaveLength(2);

    return read;
  });

  await page.view.navigate(`${fresh.url}/`);
  await page.waitForText('Sow the peas in March.');

  expect({
    texts,
    keys: fresh.requests.map((request) => request.headers['x-api-key']),
  }).toStrictEqual({
    texts: ['When should I sow the peas?', 'Sow the peas in March.'],
    keys: ['a-shed-key'],
  });
});

test('it expires a minimized tab after 90 seconds and counts it again on return', async () => {
  const ctx = await setupTest();
  const fresh = await ctx.startNew('Sow the peas in March.');
  const first = await ctx.openHTTP2Page(fresh);
  const second = await openBrowserPage(fresh.url, fresh.issueCode);

  const waitForWatchers = (count: number) =>
    waitFor(() => {
      expect(fresh.live?.watchers.read('conversation')).toBe(count);
    });

  await first.signIn();

  await waitForWatchers(1);

  const lastShownAtMs = fresh.live?.readLastShownAtMs();

  await second.signIn();

  await waitForWatchers(2);

  second.view.close();

  await waitForWatchers(1);

  // a move inside the page keeps its feed, and shows no thread
  await first.view.click('nav[aria-label="Main"] a[href="/activity"]');
  await first.waitForSelector('aside nav a[href="/approvals"]');
  await first.view.click('aside nav a[href="/approvals"]');

  await waitForWatchers(0);

  await first.view.click('nav[aria-label="Main"] a[href="/"]');
  await first.waitForSelector('aside nav a[href="/threads"]');
  await first.view.click('aside nav a[href="/threads"]');
  await first.waitForSelector('main a[href="/"]');
  await first.view.click('main a[href="/"]');

  await waitForWatchers(1);

  await first.hide();

  const beforeExpiry = fresh.live?.watchers.read('conversation');

  fresh.clock.advance(90_001);

  await waitForWatchers(0);

  await first.show();

  await waitForWatchers(1);

  await first.clickButton('Session controls');
  await first.clickButton('Sign out');
  await first.clickButton('Sign out now');

  await waitForWatchers(0);

  expect({
    beforeExpiry,
    lastShownAtMs,
    afterSignOut: fresh.live?.readLastShownAtMs(),
  }).toStrictEqual({
    beforeExpiry: 1,
    lastShownAtMs: expect.any(Number),
    afterSignOut: null,
  });
});

test('it sends from five visible windows beside one minimized window on HTTP/1', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);

  const counter = ctx.countStreams(served);

  const first = await openBrowserPage(counter.url, served.issueCode);

  await first.signIn();

  const visible = [first];

  for (let tab = 1; tab < 5; tab += 1) {
    const page = await openBrowserPage(counter.url, served.issueCode);

    await page.view.navigate(`${counter.url}/failures`);
    await page.waitForText('Nothing keeps failing');

    visible.push(page);
  }

  await waitFor(() => {
    expect(counter.countOpen()).toBe(5);
  });

  const hidden = await openBrowserPage(counter.url, served.issueCode);

  await hidden.view.navigate(`${counter.url}/failures`);

  await waitFor(() => {
    expect(counter.countOpen()).toBe(6);
  });

  await hidden.hide();

  await waitFor(() => {
    expect(counter.countOpen()).toBe(5);
  });

  const states = await Promise.all(
    [...visible, hidden].map((page) => page.view.evaluate('document.visibilityState')),
  );

  expect(states).toStrictEqual(['visible', 'visible', 'visible', 'visible', 'visible', 'hidden']);

  await first.clickButton('Session controls');
  await first.clickButton('Pause nixie');
  await first.waitForText('nixie is paused since');
});
