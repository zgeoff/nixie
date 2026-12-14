import { expect, test } from 'bun:test';
import { renderRequestSchema } from '@heynixie/wire/render';
import { readPreviewPage } from '../test-utils';
import { readPreviewData } from '../test-utils/read-preview-data';
import { buildPreviewPage } from './build-preview-page';

function setupTest() {
  const assets = [
    { path: 'screen.js', mediaType: 'text/javascript', base64: 'Cg==' },
    { path: 'screen.css', mediaType: 'text/css', base64: 'Cg==' },
  ];

  return { assets };
}

test('it serves the entry and assets of one widget under its own preview path', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'pane',
        rows: ['1fr'],
        columns: ['1fr'],
        regions: [
          {
            name: 'board',
            column: 1,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: null,
            shown: {
              shownID: 'view',
              sequence: 1,
              untilMs: null,
              content: {
                kind: 'html',
                html: '<script src="../chart.js"></script>',
                widget: {
                  entry: 'view/index.html',
                  instance: 'chart',
                  revision: 'blue',
                  inputs: { day: 'Monday' },
                  files: [
                    {
                      path: 'chart.js',
                      mediaType: 'text/javascript',
                      base64: Buffer.from(
                        "import '/rpc/device/packages/ink@1.0.0/brush.js';",
                      ).toString('base64'),
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
    images: new Map(),
    nowMs: 1000,
    timeZone: 'UTC',
    theme: 'light',
  });

  const page = files.find((file) => file.path === 'pages/0/view/index.html');

  expect(Buffer.from(page?.base64 ?? '', 'base64').toString()).toContain('Monday');

  expect(files.find((file) => file.path === 'pages/0/chart.js')).toStrictEqual({
    path: 'pages/0/chart.js',
    mediaType: 'text/javascript',
    base64: Buffer.from(
      "import 'http://nixie-render.invalid/packages/ink@1.0.0/brush.js';",
    ).toString('base64'),
  });
});

test('it sends the browser the grid and assigned content without stored record details', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr', '2fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'schedule',
            column: 2,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: 'yellow',
            shown: {
              shownID: 'sh3k7m2q9x',
              sequence: 4,
              content: { kind: 'live', live: 'clock', format: 'HH:mm:ss' },
              untilMs: null,
            },
          },
        ],
      },
    },
    images: new Map(),
    nowMs: 1000,
    timeZone: 'Australia/Sydney',
    theme: 'dark',
  });

  expect(readPreviewData(files)).toStrictEqual({
    surface: {
      kind: 'layout',
      layout: {
        columns: ['1fr', '2fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'schedule',
            column: 2,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: 'yellow',
            content: { kind: 'live', live: 'clock', format: 'HH:mm:ss' },
            shown: 'sh3k7m2q9x',
            until: null,
          },
        ],
      },
    },
    images: {},
    nowMs: 1000,
    timeZone: 'Australia/Sydney',
    theme: 'dark',
  });
});

test('it keeps markdown as text in the data block and sends just the available image files', () => {
  const blocks = [
    { kind: 'markdown' as const, text: 'Compare </script> and <b> in the manual.' },
    { kind: 'image' as const, image: 'k3x9m2p7qa', fit: 'fill' as const },
    { kind: 'image' as const, image: 'n3p4e2t1wq', fit: 'whole' as const },
  ];

  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: { kind: 'blocks', blocks },
    images: new Map([['k3x9m2p7qa', { path: 'images/0', mediaType: 'image/png', base64: 'AQID' }]]),
    nowMs: 2000,
    timeZone: 'UTC',
    theme: 'light',
  });

  const page = readPreviewPage(files);

  expect(readPreviewData(files)).toStrictEqual({
    surface: { kind: 'blocks', blocks },
    images: { k3x9m2p7qa: 'images/0' },
    nowMs: 2000,
    timeZone: 'UTC',
    theme: 'light',
  });

  expect(page).not.toContain(blocks[0]?.text ?? '');
  expect(page).toContain('href="screen.css"');
  expect(page).toContain('src="screen.js"');

  expect(files.map((file) => file.path)).toStrictEqual([
    'index.html',
    'images/0',
    'screen.js',
    'screen.css',
  ]);
});

test('it gives the renderer a local frame path and keeps the page in its own file', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'pond',
            column: 1,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: null,
            shown: {
              shownID: 'sh3k7m2q9x',
              sequence: 5,
              untilMs: null,
              content: { kind: 'html', html: '<canvas id="pond"></canvas>' },
            },
          },
        ],
      },
    },
    images: new Map(),
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'UTC',
    theme: 'light',
  });

  const page = readPreviewPage(files);

  expect(page).not.toContain('canvas');

  expect(readPreviewData(files)).toMatchObject({
    surface: {
      layout: { regions: [{ content: { kind: 'html', frame: 'pages/0.html', images: [] } }] },
    },
  });

  expect(files.map((file) => file.path)).toStrictEqual([
    'index.html',
    'pages/0.html',
    'screen.js',
    'screen.css',
  ]);
});

test('it gives a page the policy of a device frame in a meta tag, with no network', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'pond',
            column: 1,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: null,
            shown: {
              shownID: 'sh3k7m2q9x',
              sequence: 5,
              untilMs: null,
              content: { kind: 'html', html: '<p>ripples</p>' },
            },
          },
        ],
      },
    },
    images: new Map(),
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'UTC',
    theme: 'light',
  });

  const frame = Buffer.from(files[1]?.base64 ?? '', 'base64').toString();

  expect([
    frame.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'none\''),
    frame.includes("connect-src 'none'"),
    frame.includes('<p>ripples</p>'),
  ]).toStrictEqual([true, true, true]);
});

test('it hands a page its retained message as its first message', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'pond',
            column: 1,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: null,
            shown: {
              shownID: 'sh3k7m2q9x',
              sequence: 5,
              untilMs: null,
              content: { kind: 'html', html: '<p>ripples</p>' },
            },
          },
        ],
      },
    },
    images: new Map(),
    retained: new Map([['pond', { ripples: 3 }]]),
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'UTC',
    theme: 'light',
  });

  const frame = Buffer.from(files[1]?.base64 ?? '', 'base64').toString();

  expect(frame).toContain('var buffer = [{"ripples":3}];');
});

test('it points a declared image of a page at the image file the preview holds', () => {
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [
          {
            name: 'pond',
            column: 1,
            row: 1,
            columnSpan: 1,
            rowSpan: 1,
            background: null,
            shown: {
              shownID: 'sh3k7m2q9x',
              sequence: 5,
              untilMs: null,
              content: { kind: 'html', html: '<p></p>', images: ['k3x9m2p7qa'] },
            },
          },
        ],
      },
    },
    images: new Map([['k3x9m2p7qa', { path: 'images/0', mediaType: 'image/png', base64: 'AQID' }]]),
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'UTC',
    theme: 'light',
  });

  const frame = Buffer.from(
    files.find((file) => file.path === 'pages/0.html')?.base64 ?? '',
    'base64',
  ).toString();

  expect(frame).toContain('"k3x9m2p7qa":"http://nixie-render.invalid/images/0"');
});

test('it builds a render request that the sandbox takes for the largest layout of pages with images', () => {
  const imageIDs = Array.from({ length: 36 * 20 }, (_, index) => `img${String(index)}`);
  const ctx = setupTest();

  const files = buildPreviewPage({
    assets: ctx.assets,
    surface: {
      kind: 'layout',
      layout: {
        layoutID: 'ly3k7m2q9x',
        columns: ['1fr'],
        rows: ['1fr'],
        regions: Array.from({ length: 36 }, (_, index) => ({
          name: `page${String(index)}`,
          column: 1,
          row: 1,
          columnSpan: 1,
          rowSpan: 1,
          background: null,
          shown: {
            shownID: `sh${String(index)}`,
            sequence: index + 1,
            untilMs: null,
            content: {
              kind: 'html' as const,
              html: '<p></p>',
              images: imageIDs.slice(index * 20, index * 20 + 20),
            },
          },
        })),
      },
    },
    images: new Map(
      imageIDs.map((image) => [
        image,
        { path: `images/${image}`, mediaType: 'image/png', base64: 'AA==' },
      ]),
    ),
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'UTC',
    theme: 'light',
  });

  const request = renderRequestSchema.safeParse({ width: 1920, height: 480, pixelRatio: 1, files });

  expect([files.length, request.success]).toStrictEqual([759, true]);
});
