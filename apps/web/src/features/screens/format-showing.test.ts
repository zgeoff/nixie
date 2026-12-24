import { expect, test } from 'bun:test';
import { formatShowing } from './format-showing.ts';
import {
  buildMockListedScreen,
  buildMockListedWidget,
} from './test-utils/build-mock-listed-screen.ts';

test.each([
  ['that it is off', { isOn: false }, 'Off'],
  ['a picture', { showing: { kind: 'show', fileID: 'fle_1', until: null } }, 'Shows a picture'],
  ['a message', { showing: { kind: 'show', fileID: null, until: null } }, 'Shows a message'],
  ['the idle scene', { showing: { kind: 'idle' } }, 'Shows its idle scene'],
  ['nothing', { showing: null }, 'Shows nothing'],
] as const)('it says %s', (_what, changes, text) => {
  expect(formatShowing(buildMockListedScreen(changes), [])).toBe(text);
});

test('it names the widgets of a layout', () => {
  const region = {
    column: 1,
    row: 1,
    columnSpan: 1,
    rowSpan: 1,
    background: null,
    until: null,
    packages: [],
    fetches: [],
  };

  const screen = buildMockListedScreen({
    showing: { kind: 'layout' },
    layout: {
      columns: ['1fr'],
      rows: ['1fr'],
      regions: [
        { ...region, region: 'left', instanceID: 'wdi_1' },
        { ...region, region: 'middle', instanceID: null },
        { ...region, region: 'right', instanceID: 'wdi_gone' },
      ],
    },
  });

  expect(formatShowing(screen, [buildMockListedWidget()])).toBe(
    'Shows Tides at the pier and a widget',
  );
});
