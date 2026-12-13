import { expect, test } from 'bun:test';
import { deviceLayoutSchema } from './device-layout-schema';

function setupTest() {
  const region = {
    name: 'garden',
    column: 1,
    row: 1,
    columnSpan: 1,
    rowSpan: 1,
    background: null,
    shown: 'gn7m1p3k8z',
    until: null,
  };

  return {
    region,
    layout: <const Content>(content: Content) => ({
      columns: ['1fr'],
      rows: ['1fr'],
      regions: [{ ...region, content }],
    }),
  };
}

test.each([{ kind: 'humidity' }, { kind: 'live', live: 'moisture' }])(
  'it keeps the shown ID for unknown $kind content',
  (content) => {
    const ctx = setupTest();
    const parsed = deviceLayoutSchema.parse(ctx.layout(content));

    expect(parsed).toStrictEqual(ctx.layout({ kind: 'unsupported' }));
  },
);

test.each([
  { kind: 'live' },
  { kind: 'live', live: 'countdown', to: 'soon' },
  { kind: 'image' },
  { kind: 'html', frame: '' },
  { kind: 'markdown', markdown: 12 },
])('it keeps refusing malformed $kind content from another tab', (content) => {
  const ctx = setupTest();

  expect(deviceLayoutSchema.safeParse(ctx.layout(content)).success).toBeFalse();
});

test('it refuses invalid region geometry even for an unknown kind', () => {
  const ctx = setupTest();

  const invalid = {
    ...ctx.layout(null),
    regions: [{ ...ctx.region, column: 'west', content: { kind: 'humidity' } }],
  };

  expect(deviceLayoutSchema.safeParse(invalid).success).toBeFalse();
});
