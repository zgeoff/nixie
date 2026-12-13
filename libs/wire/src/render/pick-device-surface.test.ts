import { expect, test } from 'bun:test';
import { pickDeviceSurface } from './pick-device-surface';

test.each([
  { title: 'a saved region', region: { shown: { shownID: 'c3d1w5t0jl' }, background: null } },
  {
    title: 'a live region',
    region: { content: { kind: 'markdown', markdown: 'Schedule' }, background: null },
  },
  { title: 'a background', region: { content: null, background: 'teal' } },
])('it keeps the layout visible for $title unless a show covers it', (row) => {
  const layout = { regions: [{ content: null, background: null }, row.region] };
  const idle = pickDeviceSurface({ kind: 'idle', scene: ['Saturday'] }, layout);
  const show = pickDeviceSurface({ kind: 'show', content: 'Visitors' }, layout);

  expect(idle).toStrictEqual({ kind: 'layout', layout });
  expect(show).toStrictEqual({ kind: 'blocks', blocks: ['Visitors'] });
});

test.each([
  { title: 'no layout', layout: null },
  { title: 'a blank saved region', layout: { regions: [{ shown: null, background: null }] } },
  { title: 'a blank live region', layout: { regions: [{ content: null, background: null }] } },
])('it shows the idle scene for $title', (row) => {
  expect(pickDeviceSurface({ kind: 'idle', scene: ['Saturday'] }, row.layout)).toStrictEqual({
    kind: 'blocks',
    blocks: ['Saturday'],
  });
});

test('it shows a blank screen before the first event', () => {
  expect(pickDeviceSurface(null, null)).toStrictEqual({ kind: 'blocks', blocks: [] });
});
