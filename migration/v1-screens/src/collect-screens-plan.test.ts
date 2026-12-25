import { expect, test } from 'bun:test';
import { collectScreensPlan } from './collect-screens-plan.ts';
import { buildMockOpenedRevision } from './test-utils/build-mock-opened-revision.ts';
import { buildMockPlanInputs } from './test-utils/build-mock-plan-inputs.ts';

test('it puts the instance that a screen showed in the layout, named after the screen', () => {
  const plan = collectScreensPlan(buildMockPlanInputs({}));

  expect({ screens: plan.data.screens, leftOut: plan.leftOut }).toStrictEqual({
    screens: [
      {
        screenID: 'hall',
        atMs: 5000,
        layouts: [
          {
            layoutID: 'hall',
            name: 'Hallway tablet',
            savedAtMs: 3000,
            grid: {
              columns: ['1fr'],
              rows: ['1fr'],
              regions: [
                {
                  regionID: 'hall/0',
                  region: 'main',
                  column: 1,
                  row: 1,
                  columnSpan: 1,
                  rowSpan: 1,
                  background: null,
                },
              ],
            },
            regions: [{ regionID: 'hall/0', instanceID: 'jetty' }],
          },
        ],
      },
    ],
    leftOut: [],
  });
});

test.each([
  ['words in place of a widget', { contentKind: 'markdown', until: null }],
  ['a widget for a time', { instance: 'jetty', until: 9000 }],
  ['a widget that is gone', { instance: 'unknown', until: null }],
])('it leaves a region empty that showed %s, and says so', (_what, shown) => {
  const plan = collectScreensPlan(buildMockPlanInputs({ shown }));

  expect({
    regions: plan.data.screens[0]?.layouts[0]?.regions,
    leftOut: plan.leftOut,
  }).toStrictEqual({
    regions: [{ regionID: 'hall/0', instanceID: null }],
    leftOut: [
      {
        what: 'the layout Hallway tablet',
        detail: expect.stringContaining('empty regions: main.'),
      },
    ],
  });
});

test('it says nothing of a region that was blank', () => {
  const plan = collectScreensPlan(buildMockPlanInputs({ layout: { regions: [] } }));

  expect(plan.leftOut).toStrictEqual([]);
});

test('it leaves out a widget whose newest revision does not open', () => {
  const plan = collectScreensPlan(
    buildMockPlanInputs({
      widget: { revisions: [buildMockOpenedRevision(), buildMockOpenedRevision({ body: null })] },
      layout: { regions: [] },
    }),
  );

  expect({ widgets: plan.data.widgets, leftOut: plan.leftOut }).toStrictEqual({
    widgets: [],
    leftOut: [
      {
        what: 'the widget tide',
        detail: "its newest revision doesn't open, so none of it came in",
      },
    ],
  });
});

test('it keeps the place of an older revision that does not open, and publishes the one after it by its number', () => {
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
  }).toStrictEqual({
    bodies: [undefined, 'Tide board'],
    publishes: [{ widgetID: 'tide', name: 'Tide board', revision: 2, isRetired: false }],
  });
});

test('it takes the pictures out of a widget and says how many it drew', () => {
  const body = {
    manifest: { name: 'Tide board', images: ['pic-1', 'pic-2'] },
    files: [],
  };

  const plan = collectScreensPlan(
    buildMockPlanInputs({ widget: { revisions: [buildMockOpenedRevision({ body })] } }),
  );

  expect({
    manifest: plan.data.widgets[0]?.revisions[0]?.body?.manifest,
    leftOut: plan.leftOut,
  }).toStrictEqual({
    manifest: {},
    leftOut: [
      { what: 'the widget Tide board', detail: expect.stringContaining("2 of v1's pictures") },
    ],
  });
});

test("it keeps a source's address in the form that a later check and request use", () => {
  const body = {
    manifest: { name: 'Tide board', sources: [{ url: 'https://TIDES.example:443/a/../north' }] },
    files: [],
  };

  const plan = collectScreensPlan(
    buildMockPlanInputs({ widget: { revisions: [buildMockOpenedRevision({ body })] } }),
  );

  expect(plan.data.widgets[0]?.revisions[0]?.body?.manifest).toStrictEqual({
    sources: [{ url: 'https://tides.example/north' }],
  });
});

test('it names each package to add again', () => {
  const plan = collectScreensPlan(buildMockPlanInputs({ packages: ['leaflet@1.9.4'] }));

  expect(plan.leftOut).toStrictEqual([
    { what: 'the package leaflet@1.9.4', detail: expect.stringContaining('add it again') },
  ]);
});
