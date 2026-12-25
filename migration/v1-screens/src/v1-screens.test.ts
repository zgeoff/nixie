import { expect, onTestFinished, test } from 'bun:test';
import { tmpdir } from 'node:os';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { createTestOpener, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { createV1ScreensContents } from './test-utils/create-v1-screens-contents.ts';
import { v1Screens } from './v1-screens.ts';

// The importer over one widget on one of v1's screens, with SQL run after its rows.
async function setupTest(extraSQL: readonly string[] = []) {
  const deploymentKeyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const contents = await createV1ScreensContents({
    widget: {
      widgetID: 'tidewidget',
      revisions: [
        {
          revision: 'tiderev001',
          manifest: { name: 'SEALED-NAME' },
          files: { 'index.html': '<p>Low tide</p>' },
        },
      ],
      published: 'tiderev001',
    },
    instance: { instanceID: 'tidejetty1', name: 'Jetty', inputs: {} },
    device: { deviceID: 'halldevice', name: 'Hallway tablet', savedAs: 'Evening' },
    added: { spec: 'leaflet@1.9.4', files: { 'dist/map.js': 'L={}' } },
    deploymentKeyText,
    fromSequence: 20,
  });

  const v1 = createV1TestSource({
    records: contents.records,
    extraSQL: [...contents.sql, ...extraSQL],
  });

  onTestFinished(() => {
    v1.close();
  });

  const opener = await createTestOpener(deploymentKeyText);

  const source: typeof v1.source = {
    ...v1.source,
    openSealed: (keyID, sealed, additionalData) => {
      const key = contents.keys.find((one) => one.keyID === keyID);

      return key === undefined
        ? Promise.resolve({ kind: 'lost' })
        : opener.open(keyID, key.wrapped, sealed, additionalData);
    },
  };

  const importer = v1Screens({ sourceDir: tmpdir() });
  const acts: { role: string; operation: string; input: unknown }[] = [];

  return {
    acts,
    check: () => importer.check(source),
    readHistoryReferences: () => {
      invariant(importer.historyReferences !== undefined, 'the importer names its copies');

      return importer.historyReferences(source);
    },
    convert: (answer: ConversionResult) => {
      invariant(importer.convert !== undefined, 'the importer publishes');

      return importer.convert(source, {
        act: (role, operation, input) => {
          acts.push({ role, operation, input });

          return Promise.resolve(answer);
        },
      });
    },
  };
}

test('it takes a source that holds every table', async () => {
  const ctx = await setupTest();
  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([]);
});

test('it refuses a source that lacks a table', async () => {
  const ctx = await setupTest(['drop table device_widgets']);
  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('no such table') },
  ]);
});

test('it refuses a source whose forget of a widget is unfinished', async () => {
  const ctx = await setupTest(["update projects set state = 'erasing'"]);
  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([
    { code: 'widget-forget-unfinished', detail: expect.any(String) },
  ]);
});

test('it ties the call that quoted a widget, and what a screen showed of it, to the widget', async () => {
  const ctx = await setupTest();

  const copies = [{ role: 'copies', target: { type: 'screens.widget', id: 'tidewidget' } }];

  const references = await ctx.readHistoryReferences();

  expect(references).toStrictEqual(
    new Map([
      [22, copies],
      [23, copies],
    ]),
  );
});

test('it publishes a widget as the assistant, and says that it waits when the rules ask you', async () => {
  const ctx = await setupTest();
  const report = await ctx.convert({ kind: 'asked', questionShortID: 'qst-1' });

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [],
      pending: [
        { what: 'the widget tidewidget', detail: 'waits for your answer to question qst-1' },
      ],
      unrepresentable: [],
    },
    acts: [
      {
        role: 'assistant',
        operation: 'screens.publish-widget',
        input: { widgetID: 'tidewidget', revision: 1 },
      },
    ],
  });
});

test.each([
  { kind: 'refused', detail: 'SEALED-NAME reads https://tides.example/?key=SEALED-KEY' },
  { kind: 'denied', detail: '{"rule":"SEALED-NAME"}' },
  { kind: 'invalid', detail: '[{"message":"SEALED-NAME"}]' },
] as const)('it reports a publish that was $kind with no word that v1 sealed', async (answer) => {
  const ctx = await setupTest();
  const report = await ctx.convert(answer);

  expect(report.unrepresentable).toStrictEqual([
    {
      what: 'the widget tidewidget',
      detail: `it came in as a draft, because its publish was ${answer.kind}. Ask the assistant to publish it, and it says why.`,
    },
  ]);
});

test('it leaves a retired widget as a draft', async () => {
  const ctx = await setupTest(['update device_widgets set retired = 1']);
  const report = await ctx.convert({ kind: 'done', value: null });

  expect({ listed: report.unrepresentable, acts: ctx.acts }).toStrictEqual({
    listed: [{ what: 'the widget tidewidget', detail: expect.stringContaining('it is retired') }],
    acts: [],
  });
});
