import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney } from './start-served-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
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

    // Serves the web client's build beside the API.
    start: async (model: JourneyModel) => {
      const webDir = await writeWebClientBuild(folder);

      const served = await startServedJourney(store, 0, {
        clock: buildJourneyClock(Date.UTC(2026, 11, 16, 12)),
        model,
        webDir,
      });

      running.push(served);

      return served;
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
    isBannerGone: !resumed.includes('nixie is paused'),
  }).toStrictEqual({ paused: true, isBannerGone: true });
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
