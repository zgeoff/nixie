import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { JsonObject } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openPublicNetwork } from './open-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { startImageAPIs } from './test-utils/start-image-apis.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

async function setupTest() {
  const apis = startImageAPIs();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-images-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await writeInstalledStore(folder);

  const scripted = buildScriptedProvider();

  const started = await startTestNixie({
    config: { ...files, homeZone: 'UTC' },
    deps: {
      clock: buildJourneyClock(Date.parse('2030-11-04T10:00:00Z')),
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

  const nixie = started.nixie;

  onTestFinished(() => nixie.stop({ graceMs: 0 }));

  const act = async (operation: string, input: unknown) => {
    const result = await nixie.you.actByName(operation, input);

    invariant(result.kind === 'done', `${operation} ended ${JSON.stringify(result)}`);

    return result.value;
  };

  return {
    apis,
    act,

    // Gives the whole result, for an operation that refuses.
    actByName: nixie.you.actByName,

    // Has the conversation's model use one tool, and gives back what the model reads of it.
    runTool: async (name: string, input: JsonObject) => {
      const before = scripted.requests.length;

      scripted.push({ toolUses: [{ name, input }] }, { text: 'Done.' });

      await act('conversation.post', { text: 'A picture, please.' });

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

      const value = z.object({ fields: z.array(z.unknown()) });
      const description = z.object({ version: z.string(), value });

      return z.array(z.object({ id: z.string(), description })).parse(listed);
    },

    // Sends a photo in a message, and gives back the ID that the model reads there.
    sendPhoto: async () => {
      const bytes = await encodeTestPicture({ width: 40, height: 30 }, 'png');
      const made = await act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

      const file = z.object({ file: z.string() }).parse(made).file;

      await nixie.files.writeUpload(file, { name: 'fence.png', bytes });

      scripted.push({ text: 'A fine fence.' });

      await act('conversation.post', { text: 'My fence.', files: [file] });

      const shown = await waitFor(() => {
        const found = /fle_\w+/u.exec(JSON.stringify(scripted.requests.at(-1)?.messages));

        expect(found).not.toBeNull();

        return found;
      });

      return shown?.[0] ?? '';
    },
  };
}

test('it draws a picture and changes it without asking, once a provider is connected', async () => {
  const ctx = await setupTest();

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });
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

  await ctx.act('images.connect', { provider: 'gemini', key: 'plum-plum-plum-plum' });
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

test('it asks before a photo of yours leaves, and draws from it once you approve', async () => {
  const ctx = await setupTest();

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });

  const photo = await ctx.sendPhoto();

  await ctx.runTool('images_import', { fileID: photo });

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

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });

  const photo = await ctx.sendPhoto();

  const ran = await ctx.runTool('code_run', {
    language: 'bash',
    program: 'draw out/chart.png',
    files: [{ path: 'fence.png', fileID: photo }],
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

test('it stops the assistant at the allowance of drawing, in words that say when it goes on', async () => {
  const ctx = await setupTest();

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });
  await ctx.act('spending.set-allowance', { tool: 'images.draw', period: 'day', dollars: 0.07 });
  await ctx.runTool('images_draw', { prompt: 'a heron' });

  const stopped = await ctx.runTool('images_draw', { prompt: 'one more heron' });

  expect(stopped).toContain('budget reached: images.draw-day. Resets at midnight.');
  expect(ctx.apis.requests).toHaveLength(1);
});

test("it takes a widget's copy of a drawn picture with the picture that you forget", async () => {
  const ctx = await setupTest();

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });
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

  expect(published).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: ['A picture of the widget is gone. Take it out of images.'],
    },
  });
});

test('it offers the assistant no drawing until a provider is connected', async () => {
  const ctx = await setupTest();
  const refused = await ctx.runTool('images_draw', { prompt: 'a heron' });

  expect(refused).toContain('images_draw is a deferred tool that no search has loaded');
  expect(ctx.apis.requests).toStrictEqual([]);
});
