import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import {
  COPY_FILES,
  openSqliteStore,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney } from './start-served-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-web-journey-'));

  const running: ServedJourney[] = [];

  // Bun runs these hooks first in, first out: every nixie stops before its folder goes.
  onTestFinished(async () => {
    await Promise.all(running.map((served) => served.stop()));

    await rm(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder, Date.UTC(2026, 11, 16, 12));

  return {
    writeModel: (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns),
    readTexts: readModelRequestTexts,

    // Copies the installed store and restores the copy beside it, with the same root key.
    restore: async (): Promise<InstalledStore> => {
      const opened = await openSqliteStore(store.dataPath, {
        onCommitHookError: (error) => {
          console.error(error);
        },
      });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      const copyFolder = join(folder, 'copy');

      await writeStoreCopy(opened.store, {
        folder: copyFolder,
        copyID: 'copy',
        takenAtMs: Date.UTC(2026, 11, 16, 12),
        apart: KEY_TABLES,
        seqFrom: LOG_SEQ,
        lineID: crypto.randomUUID(),
      });

      await opened.store.close();

      const dataPath = join(folder, 'restored.db');

      const joined = await restoreStoreCopy({
        dataPath: join(copyFolder, COPY_FILES.data),
        apartPath: join(copyFolder, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: dataPath,
        lineID: crypto.randomUUID(),
      });

      invariant(joined.kind === 'joined', `the restore ended ${joined.kind}`);

      return { dataPath, rootKeyPath: store.rootKeyPath };
    },

    // Serves the web client's build beside the API, on the installed store unless the test names
    // another.
    start: async (model: JourneyModel, served: InstalledStore = store) => {
      const webDir = await writeWebClientBuild(folder);

      const started = await startServedJourney(served, 0, {
        clock: buildJourneyClock(Date.UTC(2026, 11, 16, 12)),
        model,
        webDir,
      });

      running.push(started);

      return started;
    },
  };
}

test('it pauses nixie from the banner, says who paused it, and resumes it', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.webURL, served.issueCode);

  await page.signIn();
  await page.clickButton('Pause nixie');

  const paused = await page.waitForText('No task takes a new step until you resume it.');

  await page.clickButton('Resume nixie');

  const resumed = await page.waitForText('Pause nixie');

  expect({
    paused:
      /nixie is paused by you since .+\. No task takes a new step until you resume it\./u.test(
        paused,
      ),
    offersPause: paused.includes('Pause nixie'),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ paused: true, offersPause: false, isBannerGone: true });
});

test('it shows a pause and a resume that another device makes while the page is open, with no reload', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.webURL, served.issueCode);

  await page.signIn();
  await page.waitForText('Pause nixie');

  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  await laptop.act('kernel.pause', {});

  const paused = await page.waitForText('No task takes a new step until you resume it.');

  await laptop.act('kernel.resume', {});

  const resumed = await page.waitForText('Pause nixie');

  expect({
    isPaused: paused.includes('nixie is paused by you'),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ isPaused: true, isBannerGone: true });
});

test('it says a restore paused nixie, that approvals will be asked again, and resumes it', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const restored = await ctx.restore();
  const served = await ctx.start(model, restored);
  const page = await openBrowserPage(served.webURL, served.issueCode);

  await page.signIn();

  const paused = await page.waitForText(
    'Approvals you gave before the restore will be asked again.',
  );

  await page.clickButton('Resume nixie');

  const resumed = await page.waitForText('Pause nixie');

  expect({
    paused:
      /nixie is paused by a restore since .+\. No task takes a new step until you resume it\./u.test(
        paused,
      ),
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ paused: true, isBannerGone: true });
});

test.each([
  {
    name: 'pause',
    before: [],
    button: 'Pause nixie',
    alert: 'The pause did not finish. Try again.',
  },
  {
    name: 'resume',
    before: ['kernel.pause'] as const,
    button: 'Resume nixie',
    alert: 'The resume did not finish. Try again.',
  },
])('it says the $name did not finish when nixie has stopped', async (row) => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);
  const served = await ctx.start(model);
  const page = await openBrowserPage(served.webURL, served.issueCode);
  const enrolled = await served.enrol('Laptop');

  const laptop = served.client(enrolled.token);

  for (const operation of row.before) {
    await laptop.act(operation, {});
  }

  await page.signIn();
  await page.waitForText(row.button);
  await served.stop();
  await page.clickButton(row.button);

  const shown = await page.waitForText(row.alert);

  expect(shown).toInclude(row.button);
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
  const page = await openBrowserPage(served.webURL, served.issueCode);

  await page.signIn();
  await page.send('I grow sweet peas by the fence.');

  const shown = await page.waitForText('I noted the sweet peas.');
  const laptop = await served.enrol('Laptop');
  const notes = await served.client(laptop.token).act('notebook.list', {});

  expect({
    isYoursShown: shown.includes('I grow sweet peas by the fence.'),
    titles: notes.kind === 'done' ? notes.value.map((note) => note.title) : [],
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
  }).toStrictEqual({
    isYoursShown: true,
    titles: ['Sweet peas'],
    result: [expect.stringContaining('"kind":"written"')],
  });
});
