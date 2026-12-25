import { expect, onTestFinished, test } from 'bun:test';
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
          manifest: { name: 'Tide board' },
          files: { 'index.html': '<p>Low tide</p>' },
        },
      ],
      published: 'tiderev001',
    },
    instance: { instanceID: 'tidejetty1', name: 'Jetty', inputs: {} },
    device: { deviceID: 'halldevice', name: 'Hallway tablet', savedAs: 'Evening' },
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

  const importer = v1Screens();
  const acts: { role: string; operation: string; input: unknown }[] = [];

  return {
    acts,
    check: () => importer.check(source),
    readHistoryReferences: () => {
      invariant(importer.historyReferences !== undefined, 'the importer names its copies');

      return importer.historyReferences(source);
    },
    convert: () => {
      invariant(importer.convert !== undefined, 'the importer publishes');

      return importer.convert(source, {
        act: (role, operation, input) => {
          acts.push({ role, operation, input });

          return Promise.resolve({ kind: 'asked', questionShortID: 'qst-1' });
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
  const report = await ctx.convert();

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [],
      pending: [
        { what: 'the widget Tide board', detail: 'waits for your answer to question qst-1' },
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

test('it leaves a retired widget as a draft', async () => {
  const ctx = await setupTest(['update device_widgets set retired = 1']);
  const report = await ctx.convert();

  expect({ listed: report.unrepresentable, acts: ctx.acts }).toStrictEqual({
    listed: [{ what: 'the widget Tide board', detail: expect.stringContaining('it is retired') }],
    acts: [],
  });
});
