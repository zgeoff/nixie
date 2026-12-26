import { expect, test } from 'bun:test';
import { parseToolOverrides } from './parse-tool-overrides.ts';

test('it reads the corrections from JSON', () => {
  const parsed = parseToolOverrides(
    '{"garden.water":{"changes_data":true,"check":"garden.read-log"}}',
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    overrides: {
      'garden.water': {
        changesData: true,
        isUndoable: false,
        destinations: {},
        amount: null,
        content: null,
        repeatKey: null,
        check: 'garden.read-log',
      },
    },
  });
});

test.each([
  [
    'a list',
    '["marker-larkspur"]',
    'must map each tool, such as garden.water, to what you correct of it, as JSON',
  ],
  [
    'text that is no JSON',
    '{marker-larkspur',
    'must map each tool, such as garden.water, to what you correct of it, as JSON',
  ],
  [
    'a wrong value',
    '{"garden.water":{"changes_data":"marker-larkspur"}}',
    'must map each tool, such as garden.water, to what you correct of it, as JSON: at garden.water.changes_data, Invalid input: expected boolean, received string',
  ],
])('it names the place that is wrong in %s, and never the value', (_name, text, message) => {
  expect(parseToolOverrides(text)).toStrictEqual({ kind: 'invalid', message });
});
