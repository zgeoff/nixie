import { expect, test } from 'bun:test';
import { collectScreensPlan } from './collect-screens-plan.ts';
import { buildMockOpenedRevision } from './test-utils/build-mock-opened-revision.ts';
import { buildMockPlanInputs } from './test-utils/build-mock-plan-inputs.ts';

test('it leaves out each screen and each saved layout, and names them', () => {
  const plan = collectScreensPlan(
    buildMockPlanInputs({
      source: {
        screenNames: ['Hallway tablet'],
        savedLayouts: [{ name: 'Evening', deviceName: 'Hallway tablet' }],
      },
    }),
  );

  expect(plan.leftOut).toStrictEqual([
    { what: 'the screen Hallway tablet', detail: expect.stringContaining('Sign it in again') },
    {
      what: 'the layout Evening of Hallway tablet',
      detail: expect.stringContaining('only on the screen that it was saved on'),
    },
  ]);
});

test.each([
  ['does not open', null, "its newest revision doesn't open"],
  [
    'has no name',
    { manifest: { entry: 'index.html' }, manifestBlobID: 'settings-2', files: [] },
    'or has no name',
  ],
])('it leaves out a widget whose newest revision %s', (_what, body, reason) => {
  const plan = collectScreensPlan(
    buildMockPlanInputs({
      widget: { revisions: [buildMockOpenedRevision(), buildMockOpenedRevision({ body })] },
    }),
  );

  expect({ widgets: plan.data.widgets, leftOut: plan.leftOut }).toStrictEqual({
    widgets: [],
    leftOut: [{ what: 'the widget tide', detail: expect.stringContaining(reason) }],
  });
});

test('it keeps the place of an older revision that does not open, says so, and publishes the one after it by its number', () => {
  const plan = collectScreensPlan(
    buildMockPlanInputs({
      widget: {
        revisions: [
          buildMockOpenedRevision({ revision: 'rev-lost', body: null }),
          buildMockOpenedRevision(),
        ],
        publishedRevision: 'rev-1',
      },
    }),
  );

  expect({
    bodies: plan.data.widgets[0]?.revisions.map((revision) => revision.body?.name),
    publishes: plan.publishes,
    leftOut: plan.leftOut,
  }).toStrictEqual({
    bodies: [undefined, 'Tide board'],
    publishes: [{ widgetID: 'tide', revision: 2, lost: [], isRetired: false }],
    leftOut: [
      {
        what: 'the widget tide',
        detail: expect.stringContaining('1 of its older revisions came in empty'),
      },
    ],
  });
});

test('it brings in a widget without the settings that nixie cannot keep, and names them', () => {
  const manifest = { name: 'Tide board', entry: 'index.html', inputs: 7 };

  const revision = buildMockOpenedRevision({
    body: { manifest, manifestBlobID: 'settings-1', files: [] },
  });

  const plan = collectScreensPlan(
    buildMockPlanInputs({
      widget: { revisions: [revision, revision], publishedRevision: 'rev-1' },
    }),
  );

  expect({
    bodies: plan.data.widgets[0]?.revisions.map((one) => one.body?.manifest),
    publishes: plan.publishes,
    leftOut: plan.leftOut,
  }).toStrictEqual({
    bodies: [{ entry: 'index.html' }, { entry: 'index.html' }],
    publishes: [{ widgetID: 'tide', revision: 1, lost: ['inputs'], isRetired: false }],
    leftOut: [
      { what: 'the widget tide', detail: expect.stringContaining('had them: inputs.') },
      { what: 'the widget tide', detail: expect.stringContaining('1 of its older revisions') },
    ],
  });
});

test('it counts the bytes of a revision that came in empty as left out', () => {
  const damaged = buildMockOpenedRevision({
    body: {
      manifest: { entry: 'index.html' },
      manifestBlobID: 'settings-0',
      files: [{ path: 'index.html', mediaType: 'text/html', blobID: 'blob-0' }],
    },
  });

  const contents = new Map([
    ['blob-0', new Uint8Array([0])],
    ['settings-0', new Uint8Array([0])],
    ['blob-1', new Uint8Array([1])],
    ['settings-1', new Uint8Array([1])],
  ]);

  const inputs = buildMockPlanInputs({
    widget: { revisions: [damaged, buildMockOpenedRevision()], contents },
  });

  const plan = collectScreensPlan(inputs);

  expect({
    contents: [...(plan.data.widgets[0]?.contents.keys() ?? [])],
    blobs: plan.imported.get('project_blobs'),
  }).toStrictEqual({ contents: ['blob-1'], blobs: 2 });
});

test('it gives a widget its own copy of each picture that came in, and names each one that v1 no longer holds', () => {
  const body = {
    manifest: { name: 'Tide board', images: ['pic-1', 'pic-2'] },
    manifestBlobID: 'settings-1',
    files: [],
  };

  const lineage = [
    { type: 'images.image', id: 'image-1' },
    { type: 'conversation.message', id: 'message-1' },
  ];

  const held = { lineage, fileID: 'file-1', bytes: new Uint8Array([7]), hasPhoto: true };

  const plan = collectScreensPlan(
    buildMockPlanInputs({
      widget: { revisions: [buildMockOpenedRevision({ body })] },
      pictures: new Map([['pic-1', held]]),
    }),
  );

  const [widget] = plan.data.widgets;

  expect({
    images: widget?.revisions[0]?.body?.images,
    contents: widget?.contents,
    blobs: plan.imported.get('project_blobs'),
    leftOut: plan.leftOut,
  }).toStrictEqual({
    images: [
      {
        earlierID: 'pic-1',
        originalID: 'file-1',
        lineage,
        fileID: 'pic-1 in tide',
        isPhoto: true,
      },
    ],
    contents: new Map([['pic-1 in tide', new Uint8Array([7])]]),
    blobs: 1,
    leftOut: [{ what: 'the widget tide', detail: expect.stringContaining('it drew: pic-2.') }],
  });
});

test("it keeps a source's address in the form that a later check and request use", () => {
  const body = {
    manifest: { name: 'Tide board', sources: [{ url: 'https://TIDES.example:443/a/../north' }] },
    manifestBlobID: 'settings-1',
    files: [],
  };

  const plan = collectScreensPlan(
    buildMockPlanInputs({ widget: { revisions: [buildMockOpenedRevision({ body })] } }),
  );

  expect(plan.data.widgets[0]?.revisions[0]?.body?.manifest).toStrictEqual({
    sources: [{ url: 'https://tides.example/north' }],
  });
});

test('it brings in a package whose files are there, and names each other one to add again', () => {
  const recorded = { integrity: 'sha512-x', publisher: 'someone', bytes: 1, paths: ['a.js'] };
  const files = [{ path: 'a.js', bytes: new Uint8Array([1]) }];

  const plan = collectScreensPlan(
    buildMockPlanInputs({
      packages: [
        { ...recorded, spec: 'leaflet@1.9.4', atMs: 2000, kind: 'read', files },
        { ...recorded, spec: 'ink@1.0.0', atMs: 2000, kind: 'missing' },
        { ...recorded, spec: 'reef@2.0.0', atMs: 2000, kind: 'differs' },
      ],
    }),
  );

  expect({
    packages: plan.data.packages,
    count: plan.imported.get('device_packages'),
    leftOut: plan.leftOut,
  }).toStrictEqual({
    packages: [
      {
        packageID: 'id of leaflet@1.9.4',
        fileID: 'file of leaflet@1.9.4',
        name: 'leaflet',
        version: '1.9.4',
        publisher: 'someone',
        integrity: 'sha512-x',
        atMs: 2000,
        files,
      },
    ],
    count: 1,
    leftOut: [
      { what: 'the package ink@1.0.0', detail: expect.stringContaining('is gone') },
      { what: 'the package reef@2.0.0', detail: expect.stringContaining('its size') },
    ],
  });
});

test.each(['https://192.168.1.7/status', 'https://10.0.0.4/', 'https://router/'])(
  'it brings in a widget that fetched %s without its sources, and names them',
  (url) => {
    const revision = buildMockOpenedRevision({
      body: {
        manifest: { name: 'Tide board', entry: 'index.html', sources: [{ url }] },
        manifestBlobID: 'settings-1',
        files: [],
      },
    });

    const plan = collectScreensPlan(
      buildMockPlanInputs({ widget: { revisions: [revision], publishedRevision: 'rev-1' } }),
    );

    expect([
      plan.data.widgets[0]?.revisions[0]?.body?.manifest,
      plan.publishes[0]?.lost,
    ]).toStrictEqual([{ entry: 'index.html' }, ['sources']]);
  },
);
